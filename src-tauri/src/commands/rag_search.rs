//! Hybrid search over the RAG index (`rag.rs`): cosine similarity against
//! every chunk vector, plus trigram keyword matches from `chunks_fts`, merged
//! by reciprocal rank fusion. Vector hits find paraphrases and other
//! languages; keyword hits find exact names the model may blur.

use super::rag::{embed_texts, pool_for, RagState};
use serde::Serialize;
use sqlx::{Row, SqlitePool};
use std::collections::{HashMap, HashSet};
use tauri::{AppHandle, Manager};

/// E5 pairs this with the `passage: ` prefix used at index time.
const QUERY_PREFIX: &str = "query: ";
/// How many hits each ranking contributes before fusion.
const CANDIDATES: usize = 30;
/// Standard RRF constant: damps the gap between rank 1 and rank 2.
const RRF_K: f32 = 60.0;
const DEFAULT_RESULTS: usize = 10;
/// E5 rates even unrelated text around 0.70; meaning matches below this are noise.
const MIN_SIMILARITY: f32 = 0.80;
/// E5 scores a short message like "hello" ~0.80+ against everything, so raw
/// similarity can't tell a match from noise. What can: whether the best
/// candidates stand out from the shortlist. Below this gap (best minus the
/// shortlist's mean), no meaning match counts.
/// ponytail: tuned by eye for multilingual-e5; make it a setting if vaults disagree.
const MIN_STANDOUT: f32 = 0.03;
/// Of the gap between the shortlist's mean and the best, a match must clear this share.
const STANDOUT_SHARE: f32 = 0.5;
const MAX_RESULTS: usize = 50;
/// The trigram tokenizer can't match anything shorter.
const MIN_TRIGRAM_CHARS: usize = 3;
/// Keyword rows fetched per kept candidate, since `mentions` drops substring hits.
const KEYWORD_OVERFETCH: usize = 3;
/// Link expansion (deep search only): notes linked to or from the best few note hits
/// add their best chunk. The vault version of PaperQA2's citation traversal.
const LINK_SEEDS: usize = 5;
const MAX_LINKED: usize = 10;

/// Every chunk vector of one vault, unit length, in memory.
pub struct VectorCache {
    root: String,
    entries: Vec<(i64, Vec<f32>)>,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    pub(crate) id: i64,
    pub(crate) source_path: String,
    pub(crate) source_kind: String,
    pub(crate) locator: String,
    pub(crate) text: String,
    /// Fused RRF score; higher is better.
    pub(crate) score: f32,
    /// Cosine similarity, when the chunk was among the vector candidates.
    pub(crate) similarity: Option<f32>,
    /// 1-based ranks in each list; `None` = not in that list.
    pub(crate) vector_rank: Option<usize>,
    pub(crate) keyword_rank: Option<usize>,
    /// The note hit this one links to or from, when link expansion added it.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) via_link: Option<String>,
    /// Evidence step (`evidence.rs`): what the chunk says about the query, and its 0–10 grade.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) summary: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) grade: Option<f32>,
}

#[cfg(test)]
impl SearchHit {
    pub(crate) fn for_test(id: i64, text: &str) -> Self {
        SearchHit {
            id, source_path: "n.md".into(), source_kind: "note".into(), locator: String::new(), text: text.into(),
            score: 0.0, similarity: None, vector_rank: None, keyword_rank: None, via_link: None, summary: None, grade: None,
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RetrievalTrace {
    pub(crate) query: String,
    pub(crate) hits: Vec<SearchHit>,
    /// Embedding plus ranking, for the card's receipt.
    pub(crate) elapsed_ms: u64,
    /// For the agent: how the hits were picked, or why a step was skipped.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) note: Option<String>,
}

#[derive(Debug, PartialEq)]
struct Fused {
    id: i64,
    score: f32,
    similarity: Option<f32>,
    vector_rank: Option<usize>,
    keyword_rank: Option<usize>,
    via_link: Option<String>,
}

pub(crate) fn from_blob(bytes: &[u8]) -> Vec<f32> {
    bytes.chunks_exact(4).map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]])).collect()
}

pub(crate) fn normalize(vector: Vec<f32>) -> Vec<f32> {
    let norm = vector.iter().map(|x| x * x).sum::<f32>().sqrt();
    if norm == 0.0 {
        return vector;
    }
    vector.into_iter().map(|x| x / norm).collect()
}

async fn load_vectors(pool: &SqlitePool) -> Result<Vec<(i64, Vec<f32>)>, String> {
    let rows = sqlx::query("SELECT id, embedding FROM chunks").fetch_all(pool).await.map_err(|e| e.to_string())?;
    Ok(rows
        .into_iter()
        .map(|row| (row.get("id"), normalize(from_blob(row.get::<&[u8], _>("embedding")))))
        .collect())
}

/// ponytail: scans every vector per query (a few ms at 50k chunks); move to sqlite-vec past ~200k.
fn vector_ranking(entries: &[(i64, Vec<f32>)], query: &[f32], limit: usize) -> Vec<(i64, f32)> {
    let mut scored: Vec<(i64, f32)> = entries
        .iter()
        .map(|(id, vector)| (*id, vector.iter().zip(query).map(|(a, b)| a * b).sum()))
        .collect();
    scored.sort_by(|a, b| b.1.total_cmp(&a.1));
    scored.truncate(limit);
    scored
}

/// Query words, lowercased, punctuation trimmed from the ends, 3+ characters.
fn query_terms(query: &str) -> Vec<String> {
    query
        .split_whitespace()
        .map(|word| word.trim_matches(|c: char| !c.is_alphanumeric()).to_lowercase())
        .filter(|word| word.chars().count() >= MIN_TRIGRAM_CHARS)
        .collect()
}

/// Each term as a quoted phrase (so FTS operators typed by the user stay
/// literal), any of them may match.
fn fts_query(terms: &[String]) -> Option<String> {
    let quoted: Vec<String> = terms.iter().map(|term| format!("\"{}\"", term.replace('"', "\"\""))).collect();
    (!quoted.is_empty()).then(|| quoted.join(" OR "))
}

/// Trigram matches are substrings, so "hey" matches "they". An ASCII term must
/// match a whole word; other terms may match inside one, so 옥신 still finds 옥신이.
/// ponytail: Korean nouns are still substrings (신 inside 옥신); a ko-dic tokenizer
/// (lindera) fixes that at the cost of a new dependency and an FTS rebuild.
fn mentions(text: &str, term: &str) -> bool {
    if !term.is_ascii() {
        return text.contains(term);
    }
    let is_word = |c: Option<char>| c.is_some_and(char::is_alphanumeric);
    text.match_indices(term).any(|(start, _)| {
        !is_word(text[..start].chars().next_back()) && !is_word(text[start + term.len()..].chars().next())
    })
}

async fn keyword_ranking(pool: &SqlitePool, query: &str, limit: usize) -> Result<Vec<i64>, String> {
    let terms = query_terms(query);
    let Some(expression) = fts_query(&terms) else {
        return Ok(Vec::new());
    };
    let rows = sqlx::query(
        "SELECT c.id, c.text FROM chunks_fts JOIN chunks c ON c.id = chunks_fts.rowid
         WHERE chunks_fts MATCH ? ORDER BY bm25(chunks_fts) LIMIT ?",
    )
    .bind(expression)
    .bind((limit * KEYWORD_OVERFETCH) as i64)
    .fetch_all(pool)
    .await
    .map_err(|e| e.to_string())?;
    Ok(rows
        .into_iter()
        .filter(|row| {
            let text = row.get::<&str, _>("text").to_lowercase();
            terms.iter().any(|term| mentions(&text, term))
        })
        .map(|row| row.get("id"))
        .take(limit)
        .collect())
}

/// Meaning matches worth showing: the ones that stand out from the shortlist.
/// `vector` is the shortlist, best first; keyword matches are kept as they are
/// (exact words are real signal).
fn relevant(vector: Vec<(i64, f32)>) -> Vec<(i64, f32)> {
    let Some(&(_, best)) = vector.first() else { return vector };
    let mean = vector.iter().map(|(_, similarity)| similarity).sum::<f32>() / vector.len() as f32;
    if best - mean < MIN_STANDOUT {
        return Vec::new();
    }
    let cutoff = MIN_SIMILARITY.max(mean + (best - mean) * STANDOUT_SHARE);
    vector.into_iter().filter(|(_, similarity)| *similarity >= cutoff).collect()
}

/// Reciprocal rank fusion: each list adds 1 / (RRF_K + rank).
fn fuse(vector: &[(i64, f32)], keyword: &[i64], limit: usize) -> Vec<Fused> {
    let mut by_id: HashMap<i64, Fused> = HashMap::new();
    let blank = |id| Fused { id, score: 0.0, similarity: None, vector_rank: None, keyword_rank: None, via_link: None };
    for (index, (id, similarity)) in vector.iter().enumerate() {
        let entry = by_id.entry(*id).or_insert_with(|| blank(*id));
        entry.score += 1.0 / (RRF_K + (index + 1) as f32);
        entry.similarity = Some(*similarity);
        entry.vector_rank = Some(index + 1);
    }
    for (index, id) in keyword.iter().enumerate() {
        let entry = by_id.entry(*id).or_insert_with(|| blank(*id));
        entry.score += 1.0 / (RRF_K + (index + 1) as f32);
        entry.keyword_rank = Some(index + 1);
    }
    let mut fused: Vec<Fused> = by_id.into_values().collect();
    fused.sort_by(|a, b| b.score.total_cmp(&a.score).then(a.id.cmp(&b.id)));
    fused.truncate(limit);
    fused
}

async fn hydrate(pool: &SqlitePool, fused: Vec<Fused>) -> Result<Vec<SearchHit>, String> {
    if fused.is_empty() {
        return Ok(Vec::new());
    }
    let placeholders = vec!["?"; fused.len()].join(", ");
    let sql = format!("SELECT id, source_path, source_kind, locator, text FROM chunks WHERE id IN ({placeholders})");
    let mut query = sqlx::query(&sql);
    for hit in &fused {
        query = query.bind(hit.id);
    }
    let mut rows: HashMap<i64, sqlx::sqlite::SqliteRow> = query
        .fetch_all(pool)
        .await
        .map_err(|e| e.to_string())?
        .into_iter()
        .map(|row| (row.get("id"), row))
        .collect();
    Ok(fused
        .into_iter()
        .filter_map(|hit| {
            let row = rows.remove(&hit.id)?;
            Some(SearchHit {
                id: hit.id,
                source_path: row.get("source_path"),
                source_kind: row.get("source_kind"),
                locator: row.get("locator"),
                text: row.get("text"),
                score: hit.score,
                similarity: hit.similarity,
                vector_rank: hit.vector_rank,
                keyword_rank: hit.keyword_rank,
                via_link: hit.via_link,
                summary: None,
                grade: None,
            })
        })
        .collect())
}

/// For each linked file, its chunk closest to the query; the best `limit` files,
/// as hits with no rank (found by link). `files` maps chunk id → (its file, the hit it links from).
fn best_linked(entries: &[(i64, Vec<f32>)], query: &[f32], files: &HashMap<i64, (String, String)>, limit: usize) -> Vec<Fused> {
    let mut best: HashMap<&str, (i64, f32)> = HashMap::new();
    for (id, vector) in entries {
        let Some((path, _)) = files.get(id) else { continue };
        let similarity: f32 = vector.iter().zip(query).map(|(a, b)| a * b).sum();
        if best.get(path.as_str()).is_none_or(|(_, current)| similarity > *current) {
            best.insert(path, (*id, similarity));
        }
    }
    let mut picked: Vec<(i64, f32)> = best.into_values().collect();
    picked.sort_by(|a, b| b.1.total_cmp(&a.1).then(a.0.cmp(&b.0)));
    picked.truncate(limit);
    picked
        .into_iter()
        .map(|(id, similarity)| Fused {
            id,
            score: 0.0,
            similarity: Some(similarity),
            vector_rank: None,
            keyword_rank: None,
            via_link: files.get(&id).map(|(_, from)| from.clone()),
        })
        .collect()
}

/// Chunks of notes linked to or from `seeds` (vault paths), excluding files in `skip`:
/// chunk id → (its file, the seed it links from). Uses the app's `notes`/`links` tables.
async fn linked_chunks(pool: &SqlitePool, seeds: &[String], skip: &HashSet<&str>) -> Result<HashMap<i64, (String, String)>, String> {
    if seeds.is_empty() {
        return Ok(HashMap::new());
    }
    let placeholders = vec!["?"; seeds.len()].join(", ");
    let sql = format!(
        "SELECT c.id, c.source_path, seed.path AS seed_path FROM notes seed
         JOIN links l ON l.source_id = seed.id OR l.target_id = seed.id
         JOIN notes other ON other.id = CASE WHEN l.source_id = seed.id THEN l.target_id ELSE l.source_id END
         JOIN chunks c ON c.source_path = other.path
         WHERE seed.path IN ({placeholders}) AND other.id <> seed.id"
    );
    let mut query = sqlx::query(&sql);
    for seed in seeds {
        query = query.bind(seed);
    }
    let rows = query.fetch_all(pool).await.map_err(|e| format!("link expansion: {e}"))?;
    Ok(rows
        .into_iter()
        .map(|row| (row.get::<i64, _>("id"), (row.get::<String, _>("source_path"), row.get::<String, _>("seed_path"))))
        .filter(|(_, (path, _))| !skip.contains(path.as_str()))
        .collect())
}

/// Adds the best chunk of each note linked to or from the top note hits. Returns the added hits.
async fn expand_links(pool: &SqlitePool, entries: &[(i64, Vec<f32>)], query_vector: &[f32], hits: &[SearchHit]) -> Result<Vec<SearchHit>, String> {
    let seeds: Vec<String> = hits.iter().filter(|hit| hit.source_kind == "note").take(LINK_SEEDS).map(|hit| hit.source_path.clone()).collect();
    let skip: HashSet<&str> = hits.iter().map(|hit| hit.source_path.as_str()).collect();
    let files = linked_chunks(pool, &seeds, &skip).await?;
    hydrate(pool, best_linked(entries, query_vector, &files, MAX_LINKED)).await
}

struct Found {
    hits: Vec<SearchHit>,
    note: Option<String>,
}

async fn search(
    pool: &SqlitePool,
    cache: &mut Option<VectorCache>,
    vault_root: &str,
    query: &str,
    query_vector: &[f32],
    limit: usize,
    with_links: bool,
) -> Result<Found, String> {
    if cache.as_ref().map(|c| c.root.as_str()) != Some(vault_root) {
        *cache = Some(VectorCache { root: vault_root.to_string(), entries: load_vectors(pool).await? });
    }
    let entries = cache.as_ref().map(|c| c.entries.as_slice()).unwrap_or_default();
    let vector = relevant(vector_ranking(entries, query_vector, CANDIDATES));
    let keyword = keyword_ranking(pool, query, CANDIDATES).await?;
    let mut hits = hydrate(pool, fuse(&vector, &keyword, limit)).await?;
    if !with_links {
        return Ok(Found { hits, note: None });
    }
    // A failed expansion costs only the extra hits, so the search still answers.
    match expand_links(pool, entries, query_vector, &hits).await {
        Ok(linked) => {
            hits.extend(linked);
            Ok(Found { hits, note: None })
        }
        Err(error) => {
            eprintln!("[rag] {error}");
            Ok(Found { hits, note: Some(format!("Linked notes were not added ({error}).")) })
        }
    }
}

/// The chunks most relevant to `query`, best first, with how each was found.
/// Shared by the `rag_search` command and the agents' `vault_search` tool (`agent_mcp.rs`),
/// which also asks for `with_links` (link expansion).
pub async fn run_search(app: &AppHandle, vault_root: &str, query: &str, k: Option<usize>, with_links: bool) -> Result<RetrievalTrace, String> {
    let started = std::time::Instant::now();
    let query = query.trim().to_string();
    if query.is_empty() {
        return Err("search query is empty".into());
    }
    let state = app.state::<RagState>();
    let limit = k.unwrap_or(DEFAULT_RESULTS).clamp(1, MAX_RESULTS);
    let pool = pool_for(&state, vault_root).await?;
    let query_vector = embed_texts(app, &state, vec![query.clone()], QUERY_PREFIX)
        .await?
        .pop()
        .map(normalize)
        .ok_or("query embedding missing")?;
    let mut cache = state.vectors.lock().await;
    let found = search(&pool, &mut cache, vault_root, &query, &query_vector, limit, with_links).await?;
    Ok(RetrievalTrace { query, hits: found.hits, elapsed_ms: started.elapsed().as_millis() as u64, note: found.note })
}

#[tauri::command]
pub async fn rag_search(
    app: AppHandle,
    vault_root: String,
    query: String,
    k: Option<usize>,
) -> Result<RetrievalTrace, String> {
    run_search(&app, &vault_root, &query, k, false).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::rag::{to_blob, PASSAGE_PREFIX, SCHEMA};
    use fastembed::{EmbeddingModel, TextEmbedding, TextInitOptions};
    use sqlx::sqlite::SqlitePoolOptions;

    #[test]
    fn fts_query_quotes_words_and_drops_short_ones() {
        let query = |q| fts_query(&query_terms(q));
        assert_eq!(query("Auxin 식물 a\"bc OR"), Some("\"auxin\" OR \"a\"\"bc\"".into()));
        assert_eq!(query("옥신 hi"), None);
        assert_eq!(query("thanks! (IAA-4821)"), Some("\"thanks\" OR \"iaa-4821\"".into()));
    }

    #[test]
    fn mentions_needs_whole_ascii_words_only() {
        assert!(!mentions("they said so", "hey"));
        assert!(mentions("oh, hey! there", "hey"));
        assert!(mentions("treated with iaa-4821.", "iaa-4821"));
        assert!(!mentions("hello", "hel"));
        assert!(mentions("옥신이 줄기에", "옥신"), "Korean may match inside a word (particles)");
        assert!(!mentions("", "hey"));
    }

    #[test]
    fn fuse_rewards_chunks_found_both_ways() {
        let fused = fuse(&[(1, 0.9), (2, 0.8)], &[2, 3], 10);
        assert_eq!(fused.iter().map(|f| f.id).collect::<Vec<_>>(), vec![2, 1, 3]);
        assert_eq!(fused[0].vector_rank, Some(2));
        assert_eq!(fused[0].keyword_rank, Some(1));
        assert_eq!(fused[2].similarity, None);
        assert_eq!(fuse(&[(1, 0.9), (2, 0.8)], &[], 1).len(), 1);
    }

    #[test]
    fn relevant_drops_weak_and_distant_meaning_matches() {
        let ids = |v: Vec<(i64, f32)>| relevant(v).iter().map(|(id, _)| *id).collect::<Vec<_>>();
        let flat = vec![(1, 0.84), (2, 0.835), (3, 0.83), (4, 0.825), (5, 0.82)];
        assert_eq!(ids(flat), Vec::<i64>::new(), "nothing stands out: a greeting matches nothing");
        let peaked = vec![(1, 0.90), (2, 0.88), (3, 0.84), (4, 0.82), (5, 0.82), (6, 0.82)];
        assert_eq!(ids(peaked), vec![1, 2], "only the upper half of the gap above the mean");
        let low = vec![(1, 0.79), (2, 0.72), (3, 0.71), (4, 0.70)];
        assert_eq!(ids(low), Vec::<i64>::new(), "never under the floor");
        assert_eq!(ids(vec![]), Vec::<i64>::new(), "empty stays empty");
    }

    #[test]
    fn best_linked_keeps_one_chunk_per_file_best_first() {
        let entries = vec![(1, vec![1.0, 0.0]), (2, vec![0.0, 1.0]), (3, normalize(vec![1.0, 1.0])), (4, vec![0.0, 1.0])];
        let file = |path: &str| (path.to_string(), "seed.md".to_string());
        let files = HashMap::from([(1, file("a.md")), (3, file("a.md")), (2, file("b.md")), (4, file("c.md"))]);
        let linked = best_linked(&entries, &[1.0, 0.0], &files, 2);
        assert_eq!(linked.iter().map(|f| f.id).collect::<Vec<_>>(), vec![1, 2], "a.md's best chunk is 1; b.md beats c.md on the id tie");
        assert_eq!(linked[0].via_link.as_deref(), Some("seed.md"));
        assert_eq!((linked[0].vector_rank, linked[0].keyword_rank), (None, None));
        assert!(best_linked(&entries, &[1.0, 0.0], &HashMap::new(), 5).is_empty());
    }

    #[test]
    fn linked_chunks_follows_links_both_ways_and_skips_known_files() {
        tauri::async_runtime::block_on(async {
            let pool = SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
            sqlx::raw_sql(SCHEMA).execute(&pool).await.unwrap();
            sqlx::raw_sql(
                "CREATE TABLE notes (id TEXT PRIMARY KEY, path TEXT NOT NULL);
                 CREATE TABLE links (id INTEGER PRIMARY KEY, source_id TEXT, target_id TEXT, target_raw TEXT, position INTEGER);
                 INSERT INTO notes VALUES ('s', 'seed.md'), ('o', 'out.md'), ('i', 'in.md'), ('k', 'known.md'), ('x', 'far.md');
                 INSERT INTO links (source_id, target_id) VALUES ('s', 'o'), ('i', 's'), ('s', 'k'), ('s', NULL), ('o', 'x');",
            )
            .execute(&pool)
            .await
            .unwrap();
            for (id, path) in [(1, "out.md"), (2, "in.md"), (3, "known.md"), (4, "far.md"), (5, "out.md")] {
                sqlx::query("INSERT INTO chunks (id, source_path, source_kind, locator, ord, text, hash, embedding) VALUES (?, ?, 'note', '', 0, '', '', x'')")
                    .bind(id).bind(path).execute(&pool).await.unwrap();
            }
            let skip = HashSet::from(["known.md"]);
            let files = linked_chunks(&pool, &["seed.md".to_string()], &skip).await.unwrap();
            let mut ids: Vec<i64> = files.keys().copied().collect();
            ids.sort();
            assert_eq!(ids, vec![1, 2, 5], "outgoing and incoming links; not known files, broken links or two hops away");
            assert_eq!(files[&2], ("in.md".to_string(), "seed.md".to_string()));
            assert!(linked_chunks(&pool, &[], &skip).await.unwrap().is_empty());
        });
    }

    #[test]
    fn vector_ranking_orders_by_similarity() {
        let entries = vec![(1, vec![1.0, 0.0]), (2, vec![0.0, 1.0]), (3, normalize(vec![1.0, 1.0]))];
        let ids: Vec<i64> = vector_ranking(&entries, &[0.0, 1.0], 2).iter().map(|(id, _)| *id).collect();
        assert_eq!(ids, vec![2, 3]);
    }

    /// Real model, in-memory index: `cargo test --lib rag -- --ignored`.
    #[test]
    #[ignore]
    fn hybrid_search_finds_paraphrase_and_exact_name() {
        tauri::async_runtime::block_on(async {
            let options = TextInitOptions::new(EmbeddingModel::MultilingualE5Small)
                .with_cache_dir(std::env::temp_dir().join("auxin-rag-model-test"));
            let mut model = TextEmbedding::try_new(options).expect("model loads");
            let pool = SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
            sqlx::raw_sql(SCHEMA).execute(&pool).await.unwrap();

            let chunks = [
                "Plants › Auxin\n\nAuxin gathers on the shaded side of a stem, so the stem bends toward the light.",
                "Lab › March run\n\nTreated Arabidopsis roots with IAA-4821, then measured root length.",
                // Same language as the query, unrelated topic: topic must win over language.
                "회의 › 예산\n\n분기 예산 회의가 목요일 오후로 옮겨졌다.",
            ];
            let passages: Vec<String> = chunks.iter().map(|c| format!("{PASSAGE_PREFIX}{c}")).collect();
            let vectors = model.embed(passages, None).unwrap();
            for (chunk, vector) in chunks.iter().zip(&vectors) {
                sqlx::query("INSERT INTO chunks (source_path, source_kind, locator, ord, text, hash, embedding) VALUES ('n.md', 'note', '', 0, ?, '', ?)")
                    .bind(*chunk)
                    .bind(to_blob(vector))
                    .execute(&pool)
                    .await
                    .unwrap();
            }

            let mut cache = None;
            let mut run = |query: &'static str| {
                let query_vector = normalize(model.embed(vec![format!("{QUERY_PREFIX}{query}")], None).unwrap().remove(0));
                (query, query_vector)
            };
            let (korean, korean_vector) = run("식물 줄기가 빛 쪽으로 휘는 이유");
            let hits = search(&pool, &mut cache, "/vault", korean, &korean_vector, 3, false).await.unwrap().hits;
            assert!(hits[0].text.contains("shaded side"), "Korean paraphrase should find the English auxin chunk first: {hits:?}");
            assert!(hits[2].text.contains("예산"), "the unrelated Korean chunk should rank last: {hits:?}");

            let (code, code_vector) = run("IAA-4821");
            let hits = search(&pool, &mut cache, "/vault", code, &code_vector, 3, false).await.unwrap().hits;
            assert!(hits[0].text.contains("IAA-4821"), "exact code should rank first: {hits:?}");
            assert_eq!(hits[0].keyword_rank, Some(1));
        });
    }
}

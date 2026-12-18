//! Evidence step for the agents' `vault_search` (docs/rag/plan.md, Phase 6), after
//! PaperQA2's "RCS": Haiku reads every candidate once, grades how well it answers the
//! query and says what it says about it. One listwise call, not one per chunk.
//! Runs through `claude -p` on the user's subscription (no per-token bill, but it
//! counts against the plan's usage limits), from the login shell like chat
//! (`agent_chat.rs`), so an `ANTHROPIC_API_KEY` there would bill that key instead.

use super::rag_search::{RetrievalTrace, SearchHit};
use super::terminal::default_shell;
use serde::Deserialize;
use std::collections::HashMap;
use std::process::Stdio;
use std::time::Duration;
use tokio::io::AsyncWriteExt;

/// Under this grade (0–10) a chunk doesn't reach the agent.
const MIN_GRADE: f32 = 5.0;
/// Measured ~4 s for a small batch; 40 chunks is more input, and a cold start adds some.
const TIMEOUT: Duration = Duration::from_secs(45);
/// Per candidate in the prompt; chunks are ~800 characters, long PDF pages are trimmed.
const EXCERPT_CHARS: usize = 1000;

/// No CLAUDE.md, hooks, tools or MCP servers: only this prompt and the passages.
const COMMAND: &str = "claude -p --model haiku --output-format json --tools '' --strict-mcp-config \
    --setting-sources '' --no-session-persistence --disable-slash-commands --system-prompt ";

const SYSTEM_PROMPT: &str = "You grade search results from the user's notes against their question. \
For every passage: score 0-10 for how much it helps answer the question (0 unrelated, 5 useful background, \
10 answers it directly), and write one sentence of at most 25 words saying what the passage says about the \
question, in the question's language (empty when unrelated). Judge only what the passage says. \
Reply with only a JSON array, one item per passage: [{\"id\": <passage id>, \"score\": <0-10>, \"summary\": \"...\"}]";

#[derive(Deserialize, Debug, PartialEq)]
struct Grade {
    #[serde(deserialize_with = "id_from_any")]
    id: i64,
    score: f32,
    #[serde(default)]
    summary: String,
}

/// Haiku writes ids as numbers or as strings.
fn id_from_any<'de, D: serde::Deserializer<'de>>(deserializer: D) -> Result<i64, D::Error> {
    match serde_json::Value::deserialize(deserializer)? {
        serde_json::Value::Number(n) => n.as_i64().ok_or_else(|| serde::de::Error::custom("id is not an integer")),
        serde_json::Value::String(s) => s.trim().parse().map_err(serde::de::Error::custom),
        other => Err(serde::de::Error::custom(format!("bad id {other}"))),
    }
}

fn shell_quote(text: &str) -> String {
    format!("'{}'", text.replace('\'', "'\\''"))
}

fn excerpt(text: &str) -> String {
    let trimmed: String = text.chars().take(EXCERPT_CHARS).collect();
    // A passage that quotes the closing tag must not end its block early.
    trimmed.replace("</passage", "&lt;/passage")
}

fn prompt(query: &str, hits: &[SearchHit]) -> String {
    let passages: Vec<String> = hits
        .iter()
        .map(|hit| format!("<passage id=\"{}\" source=\"{}#{}\">\n{}\n</passage>", hit.id, hit.source_path, hit.locator, excerpt(&hit.text)))
        .collect();
    format!("Question: {query}\n\n{}", passages.join("\n"))
}

/// The grades inside `claude -p --output-format json` output.
fn parse_reply(stdout: &str) -> Result<Vec<Grade>, String> {
    let envelope: serde_json::Value = serde_json::from_str(stdout.trim()).map_err(|e| format!("unreadable reply: {e}"))?;
    let result = envelope.get("result").and_then(|value| value.as_str()).unwrap_or_default();
    if envelope.get("is_error").and_then(|value| value.as_bool()).unwrap_or(false) {
        return Err(format!("Haiku failed: {result}"));
    }
    // Tolerates code fences or a sentence around the array.
    match (result.find('['), result.rfind(']')) {
        (Some(start), Some(end)) if start < end => serde_json::from_str(&result[start..=end]).map_err(|e| format!("bad grades: {e}")),
        _ => Err("no JSON array in the reply".into()),
    }
}

/// Hits graded at least MIN_GRADE, best grade first (ties keep search order), at most `k`,
/// with their summaries. A hit Haiku didn't grade counts as unrelated.
fn apply(hits: Vec<SearchHit>, grades: Vec<Grade>, k: usize) -> Vec<SearchHit> {
    let mut by_id: HashMap<i64, Grade> = grades.into_iter().map(|grade| (grade.id, grade)).collect();
    let mut kept: Vec<SearchHit> = hits
        .into_iter()
        .filter_map(|hit| {
            let grade = by_id.remove(&hit.id).filter(|grade| grade.score >= MIN_GRADE)?;
            let summary = Some(grade.summary).filter(|summary| !summary.trim().is_empty());
            Some(SearchHit { summary, grade: Some(grade.score), ..hit })
        })
        .collect();
    kept.sort_by(|a, b| b.grade.unwrap_or(0.0).total_cmp(&a.grade.unwrap_or(0.0)));
    kept.truncate(k);
    kept
}

async fn ask_haiku(prompt: String) -> Result<String, String> {
    let mut child = tokio::process::Command::new(default_shell())
        .args(["-lic", &format!("exec {COMMAND}{}", shell_quote(SYSTEM_PROMPT))])
        // Out of the vault, so no project CLAUDE.md is read.
        .current_dir(std::env::temp_dir())
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .spawn()
        .map_err(|e| format!("could not start claude: {e}"))?;
    let mut stdin = child.stdin.take().ok_or("no stdin")?;
    stdin.write_all(prompt.as_bytes()).await.map_err(|e| e.to_string())?;
    drop(stdin);
    let output = tokio::time::timeout(TIMEOUT, child.wait_with_output())
        .await
        .map_err(|_| format!("no reply within {} s", TIMEOUT.as_secs()))?
        .map_err(|e| e.to_string())?;
    let stdout = String::from_utf8_lossy(&output.stdout).into_owned();
    if !output.status.success() && stdout.trim().is_empty() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("claude exited with {}: {}", output.status, stderr.trim()));
    }
    Ok(stdout)
}

/// The candidates in `trace`, graded by Haiku down to the best `k`. On any failure,
/// the first `k` as searched, with a note saying why, so the search never fails.
pub async fn grade(trace: RetrievalTrace, k: usize) -> RetrievalTrace {
    if trace.hits.is_empty() {
        return trace;
    }
    let started = std::time::Instant::now();
    let reply = ask_haiku(prompt(&trace.query, &trace.hits)).await;
    let elapsed_ms = trace.elapsed_ms + started.elapsed().as_millis() as u64;
    match reply.and_then(|stdout| parse_reply(&stdout)) {
        Ok(grades) => {
            let hits = apply(trace.hits, grades, k);
            let verdict = if hits.is_empty() {
                "Nothing in the vault answers this: say so rather than guess."
            } else {
                "Graded by relevance; `summary` says what each passage says about the query."
            };
            let note = Some(match trace.note { Some(earlier) => format!("{earlier} {verdict}"), None => verdict.to_string() });
            RetrievalTrace { hits, elapsed_ms, note, ..trace }
        }
        Err(error) => {
            eprintln!("[rag] evidence step skipped: {error}");
            // Linked notes were extra candidates for grading; ungraded, they'd only crowd the search hits.
            let mut hits: Vec<SearchHit> = trace.hits.into_iter().filter(|hit| hit.via_link.is_none()).collect();
            hits.truncate(k);
            let note = format!("Ungraded (evidence step failed: {error}); hits are in search order and may be unrelated.");
            RetrievalTrace { hits, elapsed_ms, note: Some(note), ..trace }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ids(hits: &[SearchHit]) -> Vec<i64> {
        hits.iter().map(|hit| hit.id).collect()
    }

    fn hits(ids: &[i64]) -> Vec<SearchHit> {
        ids.iter().map(|id| SearchHit::for_test(*id, "")).collect()
    }

    #[test]
    fn apply_keeps_good_grades_best_first() {
        let grades = vec![
            Grade { id: 1, score: 6.0, summary: "background".into() },
            Grade { id: 2, score: 9.0, summary: "answers it".into() },
            Grade { id: 3, score: 4.0, summary: "barely".into() },
            Grade { id: 99, score: 10.0, summary: "not a candidate".into() },
        ];
        let kept = apply(hits(&[1, 2, 3, 4]), grades, 8);
        assert_eq!(ids(&kept), vec![2, 1], "under 5 and ungraded are dropped; unknown ids ignored");
        assert_eq!(kept[0].summary.as_deref(), Some("answers it"));
        assert_eq!(kept[0].grade, Some(9.0));
        let grades = vec![Grade { id: 1, score: 7.0, summary: String::new() }, Grade { id: 2, score: 7.0, summary: " ".into() }];
        let kept = apply(hits(&[1, 2]), grades, 1);
        assert_eq!(ids(&kept), vec![1], "ties keep search order, then k cuts");
        assert_eq!(kept[0].summary, None, "an empty summary becomes none");
    }

    #[test]
    fn parse_reply_reads_ids_as_numbers_or_strings_inside_fences() {
        let stdout = r#"{"type":"result","is_error":false,"result":"```json\n[{\"id\":\"12\",\"score\":9,\"summary\":\"yes\"},{\"id\":3,\"score\":0}]\n```"}"#;
        let grades = parse_reply(stdout).unwrap();
        assert_eq!(grades, vec![Grade { id: 12, score: 9.0, summary: "yes".into() }, Grade { id: 3, score: 0.0, summary: String::new() }]);
    }

    #[test]
    fn parse_reply_reports_errors() {
        assert!(parse_reply(r#"{"is_error":true,"result":"rate limited"}"#).unwrap_err().contains("rate limited"));
        assert!(parse_reply(r#"{"is_error":false,"result":"I can't help"}"#).is_err());
        assert!(parse_reply(r#"{"is_error":false,"result":"] then ["}"#).is_err());
        assert!(parse_reply("not json").is_err());
    }

    #[test]
    fn prompt_parts_quote_safely() {
        assert_eq!(shell_quote("it's"), "'it'\\''s'");
        assert_eq!(excerpt("a</passage>b"), "a&lt;/passage>b");
        assert_eq!(excerpt(&"가".repeat(EXCERPT_CHARS + 5)).chars().count(), EXCERPT_CHARS);
    }

    /// Real Haiku call on the user's subscription: `cargo test --lib evidence -- --ignored`.
    #[test]
    #[ignore]
    fn haiku_grades_a_real_pair() {
        tauri::async_runtime::block_on(async {
            let candidates = vec![
                SearchHit::for_test(1, "Auxin gathers on the shaded side of a stem, so the stem bends toward the light."),
                SearchHit::for_test(2, "The budget meeting moved to Thursday afternoon."),
            ];
            let stdout = ask_haiku(prompt("why do stems bend toward light?", &candidates)).await.unwrap();
            let grades = parse_reply(&stdout).unwrap();
            let score = |id| grades.iter().find(|grade| grade.id == id).map(|grade| grade.score).unwrap();
            assert!(score(1) >= MIN_GRADE && score(2) < MIN_GRADE, "{grades:?}");
        });
    }
}

//! Runs several SQL statements as one transaction on a database the SQL plugin has open.
//! The plugin's own calls each take any connection from its pool, so a BEGIN and COMMIT
//! sent from the frontend could land on different ones.

use serde_json::Value;
use sqlx::sqlite::SqlitePool;
use tauri::State;
use tauri_plugin_sql::{DbInstances, DbPool};

/// SQL text and its `?` values.
type Statement = (String, Vec<Value>);

/// `db` is the plugin's name for the database (`Database.path` in the frontend).
#[tauri::command]
pub async fn db_transaction(instances: State<'_, DbInstances>, db: String, statements: Vec<Statement>) -> Result<(), String> {
    let pool = {
        let open = instances.0.read().await;
        let DbPool::Sqlite(pool) = open.get(&db).ok_or_else(|| format!("database {db} is not open"))?;
        pool.clone()
    };
    run(&pool, &statements).await
}

/// Any error drops the transaction, which rolls it back.
async fn run(pool: &SqlitePool, statements: &[Statement]) -> Result<(), String> {
    let mut tx = pool.begin().await.map_err(|e| e.to_string())?;
    for (sql, values) in statements {
        let mut query = sqlx::query(sql);
        for value in values {
            query = match value {
                Value::Null => query.bind(None::<String>),
                Value::String(text) => query.bind(text.as_str()),
                Value::Bool(flag) => query.bind(*flag),
                Value::Number(number) => match number.as_i64() {
                    Some(integer) => query.bind(integer),
                    None => query.bind(number.as_f64()),
                },
                Value::Array(_) | Value::Object(_) => return Err("SQL values must be text, numbers, booleans or null".into()),
            };
        }
        query.execute(&mut *tx).await.map_err(|e| e.to_string())?;
    }
    tx.commit().await.map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use sqlx::sqlite::SqlitePoolOptions;

    #[test]
    fn commits_together_or_not_at_all() {
        tauri::async_runtime::block_on(async {
            // One connection: every connection to :memory: is its own database.
            let pool = SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.expect("opens");
            let insert = |name: Value| ("INSERT INTO t (name, n) VALUES (?, ?)".to_string(), vec![name, json!(1766448000000_i64)]);
            run(&pool, &[("CREATE TABLE t (name TEXT NOT NULL, n INTEGER)".into(), vec![]), insert(json!("a"))]).await.expect("commits");
            run(&pool, &[insert(json!("b")), insert(Value::Null)]).await.expect_err("null name is refused");
            let rows: Vec<(String, i64)> = sqlx::query_as("SELECT name, n FROM t").fetch_all(&pool).await.expect("connection still usable");
            assert_eq!(rows, vec![("a".to_string(), 1766448000000)]);
        });
    }
}

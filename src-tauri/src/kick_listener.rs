use futures_util::StreamExt;
use tokio_tungstenite::connect_async;

pub async fn listen(channel: &str, on_clip: impl Fn() + Send + Sync + 'static) -> Result<(), String> {
    let on_clip: std::sync::Arc<dyn Fn() + Send + Sync> = std::sync::Arc::new(on_clip);
    session(channel, &on_clip).await
}

async fn session(channel: &str, on_clip: &std::sync::Arc<dyn Fn() + Send + Sync>) -> Result<(), String> {
    let id = chatroom_id(channel).await?;
    let url = "wss://ws-us2.pusher.com/app/32cbd69e4b950bf97679?protocol=7&client=js&version=8.4.0&flash=false";
    let (mut socket, _) = connect_async(url).await.map_err(|e| e.to_string())?;
    let sub = serde_json::json!({
        "event": "pusher:subscribe",
        "data": { "auth": "", "channel": format!("chatrooms.{id}.v2") }
    });
    use futures_util::SinkExt;
    socket.send(tokio_tungstenite::tungstenite::Message::Text(sub.to_string().into())).await.map_err(|e| e.to_string())?;
    while let Some(message) = socket.next().await {
        let message = message.map_err(|e| e.to_string())?;
        let text = message.to_text().unwrap_or("");
        let Ok(json) = serde_json::from_str::<serde_json::Value>(text) else { continue };
        let payload = json.get("data").and_then(|v| v.as_str()).unwrap_or("");
        let Ok(inner) = serde_json::from_str::<serde_json::Value>(payload) else { continue };
        let content = inner.get("content").and_then(|v| v.as_str()).unwrap_or("").to_lowercase();
        if !content.contains("!klip") {
            continue;
        }
        let sender = inner.get("sender");
        let allowed = sender
            .and_then(|s| s.get("identity"))
            .map(|id| {
                id.get("badges").and_then(|b| b.as_array()).is_some_and(|badges| {
                    badges.iter().any(|b| {
                        let kind = b.get("type").and_then(|v| v.as_str()).unwrap_or("");
                        kind == "moderator" || kind == "subscriber" || kind == "broadcaster"
                    })
                })
            })
            .unwrap_or(false);
        if allowed {
            on_clip();
        }
    }
    Ok(())
}

async fn chatroom_id(channel: &str) -> Result<u64, String> {
    let url = format!("https://kick.com/api/v2/channels/{channel}");
    let json: serde_json::Value = reqwest::blocking::get(url).map_err(|e| e.to_string())?.json().map_err(|e| e.to_string())?;
    json.pointer("/chatroom/id").and_then(|v| v.as_u64()).ok_or("Sohbet odası yok".into())
}

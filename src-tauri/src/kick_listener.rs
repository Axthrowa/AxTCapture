//! Kick sohbetinde yetkili birinin yazdığı `!klip` komutunu dinler.

use futures_util::{SinkExt, StreamExt};
use std::time::{Duration, Instant};
use tokio_tungstenite::{connect_async, tungstenite::Message};

const API: &str = "https://kick.com/api/v2/channels";
/// Sohbet sunucusunun açık anahtarını verir; Kick anahtarı değiştirdiği için koda yazılmaz.
const CONNECTION: &str = "https://web.kick.com/api/v1/realtime/connection";
const TIMEOUT: Duration = Duration::from_secs(15);
/// Birkaç kişi aynı anı istediğinde tek klip alınır.
const COOLDOWN: Duration = Duration::from_secs(30);

/// `wanted` false dönene kadar (ayar kapandı ya da kanal değişti) dinler.
pub async fn listen(channel: &str, wanted: impl Fn() -> bool, on_clip: impl Fn()) -> Result<(), String> {
    let id = chatroom_id(API, channel).await?;
    let url = socket_url(&connection().await?).ok_or("Kick sohbet sunucusunu bildirmedi")?;
    let (mut socket, _) = tokio::time::timeout(TIMEOUT, connect_async(url)).await.map_err(|_| "Kick sohbeti yanıt vermedi")?.map_err(|e| e.to_string())?;
    let sub = serde_json::json!({
        "event": "pusher:subscribe",
        "data": { "auth": "", "channel": format!("chatrooms.{id}.v2") }
    });
    socket.send(Message::text(sub.to_string())).await.map_err(|e| e.to_string())?;
    let mut check = tokio::time::interval(Duration::from_secs(5));
    let mut last = None;
    loop {
        let message = tokio::select! {
            message = socket.next() => message,
            _ = check.tick() => {
                if !wanted() {
                    return Ok(());
                }
                continue;
            }
        };
        let Some(message) = message else { return Err("Kick sohbet bağlantısını kapattı".into()) };
        match understand(message.map_err(|e| e.to_string())?.to_text().unwrap_or("")) {
            Some(Said::Ping) => socket.send(Message::text(r#"{"event":"pusher:pong","data":{}}"#)).await.map_err(|e| e.to_string())?,
            Some(Said::Clip) if ready(last, Instant::now()) => {
                last = Some(Instant::now());
                on_clip();
            }
            _ => {}
        }
    }
}

#[derive(Debug, PartialEq)]
enum Said {
    Ping,
    Clip,
}

fn understand(text: &str) -> Option<Said> {
    let json: serde_json::Value = serde_json::from_str(text).ok()?;
    if json.get("event").and_then(|v| v.as_str()) == Some("pusher:ping") {
        return Some(Said::Ping);
    }
    let inner: serde_json::Value = serde_json::from_str(json.get("data")?.as_str()?).ok()?;
    if !inner.get("content")?.as_str()?.to_lowercase().contains("!klip") {
        return None;
    }
    let badges = inner.pointer("/sender/identity/badges")?.as_array()?;
    let allowed = |b: &serde_json::Value| matches!(b.get("type").and_then(|v| v.as_str()), Some("moderator" | "subscriber" | "broadcaster"));
    badges.iter().any(allowed).then_some(Said::Clip)
}

fn ready(last: Option<Instant>, now: Instant) -> bool {
    last.is_none_or(|last| now.duration_since(last) >= COOLDOWN)
}

fn client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder().timeout(TIMEOUT).user_agent("AxTCapture").build().map_err(|e| e.to_string())
}

async fn fetch(request: reqwest::RequestBuilder) -> Result<serde_json::Value, String> {
    let response = request.send().await.and_then(|r| r.error_for_status()).map_err(|e| e.to_string())?;
    response.json().await.map_err(|e| e.to_string())
}

async fn connection() -> Result<serde_json::Value, String> {
    let body = serde_json::json!({
        "client": { "id": uuid::Uuid::new_v4().to_string(), "type": "web" },
        "capabilities": { "accepted_providers": [{ "provider": "pusher" }] }
    });
    fetch(client()?.post(CONNECTION).json(&body)).await
}

/// Sunucu adresi yanıttan kurulur; beklenmeyen karakter başka bir adrese bağlatamaz.
fn socket_url(answer: &serde_json::Value) -> Option<String> {
    let found = answer.pointer("/data/connections")?.as_array()?.iter().find(|c| c["provider"] == "pusher")?;
    let word = |name: &str| found["credentials"][name].as_str().filter(|v| !v.is_empty() && v.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-'));
    Some(format!("wss://ws-{}.pusher.com/app/{}?protocol=7&client=js&version=8.4.0&flash=false", word("cluster")?, word("app_key")?))
}

async fn chatroom_id(api: &str, channel: &str) -> Result<u64, String> {
    if channel.is_empty() || !channel.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-')) {
        return Err("Geçersiz kanal adı".into());
    }
    let json = fetch(client()?.get(format!("{api}/{channel}"))).await?;
    json.pointer("/chatroom/id").and_then(|v| v.as_u64()).ok_or("Sohbet odası yok".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn chat(content: &str, badge: &str) -> String {
        let data = serde_json::json!({ "content": content, "sender": { "identity": { "badges": [{ "type": badge }] } } });
        serde_json::json!({ "event": "App\\Events\\ChatMessageEvent", "data": data.to_string() }).to_string()
    }

    #[test]
    fn only_trusted_viewers_can_ask_for_a_clip() {
        assert_eq!(understand(&chat("hadi !KLIP", "moderator")), Some(Said::Clip));
        assert_eq!(understand(&chat("!klip", "og")), None);
        assert_eq!(understand(&chat("güzel klip", "moderator")), None);
        assert_eq!(understand("bozuk"), None);
        // Yanıtsız kalan yoklamada sunucu bağlantıyı keser.
        assert_eq!(understand(r#"{"event":"pusher:ping","data":{}}"#), Some(Said::Ping));
        assert_eq!(understand(r#"{"event":"pusher:ping"}"#), Some(Said::Ping));
    }

    #[test]
    fn chat_server_comes_from_kick() {
        let answer = |cluster: &str, provider: &str| {
            serde_json::json!({ "data": { "connections": [{ "provider": "centrifugo" }, { "provider": provider, "credentials": { "app_key": "abc123", "cluster": cluster } }] } })
        };
        assert!(socket_url(&answer("us2", "pusher")).unwrap().starts_with("wss://ws-us2.pusher.com/app/abc123?"));
        assert_eq!(socket_url(&answer("us2", "baska")), None);
        assert_eq!(socket_url(&answer("x.kotu.com/", "pusher")), None);
        assert_eq!(socket_url(&serde_json::json!({})), None);
    }

    #[test]
    fn repeated_requests_make_one_clip() {
        let now = Instant::now();
        assert!(ready(None, now));
        assert!(!ready(Some(now), now + COOLDOWN / 2));
        assert!(ready(Some(now), now + COOLDOWN));
    }

    /// Uygulamadaki gibi async görev içinde çağrılır: engelleyen istek burada çöker.
    #[test]
    fn chat_room_is_found_from_an_async_task() {
        use std::io::{Read, Write};
        let server = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let api = format!("http://{}", server.local_addr().unwrap());
        let worker = std::thread::spawn(move || {
            let (mut stream, _) = server.accept().unwrap();
            let mut request = [0u8; 2048];
            let n = stream.read(&mut request).unwrap();
            let body = r#"{"chatroom":{"id":668}}"#;
            write!(stream, "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()).unwrap();
            String::from_utf8_lossy(&request[..n]).lines().next().unwrap_or("").to_string()
        });
        let id = tauri::async_runtime::block_on(async move { tokio::spawn(async move { chatroom_id(&api, "kanal_1").await }).await });
        assert_eq!(id.expect("görev çöktü"), Ok(668));
        assert_eq!(worker.join().unwrap(), "GET /kanal_1 HTTP/1.1");
        // Ayardaki metin adresi değiştiremez.
        assert!(tauri::async_runtime::block_on(chatroom_id("http://127.0.0.1:1", "../x?y")).unwrap_err().contains("kanal"));
    }

    /// Gerçek Kick sohbetine 7 sn bağlanır (AXT_KICK_TEST=<kanal>); klip alınmaz.
    #[test]
    fn connects_to_a_real_chat() {
        let Ok(channel) = std::env::var("AXT_KICK_TEST") else { return };
        let started = Instant::now();
        let result = tauri::async_runtime::block_on(listen(&channel, || started.elapsed() < Duration::from_secs(4), || {}));
        println!("{result:?} {:?}", started.elapsed());
        assert_eq!(result, Ok(()));
        assert!(started.elapsed() >= Duration::from_secs(4), "bağlantı hemen kapandı");
    }
}

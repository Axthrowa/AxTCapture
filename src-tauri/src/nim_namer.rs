pub fn suggest(api_key: &str, game: &str) -> Option<String> {
    if api_key.trim().is_empty() {
        return None;
    }
    let prompt = format!("{game} klibi için 3 kelimelik dosya adı, yalnızca harf ve tire");
    let body = serde_json::json!({
        "model": "meta/llama-3.1-8b-instruct",
        "messages": [{"role": "user", "content": prompt}],
        "max_tokens": 16
    });
    let response = reqwest::blocking::Client::new()
        .post("https://integrate.api.nvidia.com/v1/chat/completions")
        .bearer_auth(api_key.trim())
        .timeout(std::time::Duration::from_secs(2))
        .json(&body)
        .send()
        .ok()?;
    let json: serde_json::Value = response.json().ok()?;
    let text = json.pointer("/choices/0/message/content")?.as_str()?;
    let slug: String = text
        .chars()
        .map(|ch| if ch.is_ascii_alphanumeric() { ch } else { '-' })
        .collect();
    let slug = slug.trim_matches('-').to_string();
    if slug.len() < 3 { None } else { Some(slug) }
}

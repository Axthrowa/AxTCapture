use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::Command;

use crate::models::Clip;

pub fn build(clips: &[Clip], output: &Path) -> Result<PathBuf, String> {
    if clips.is_empty() {
        return Err("Montaj için klip yok.".into());
    }
    let temp = output.parent().unwrap_or(Path::new(".")).join("montage_tmp");
    let _ = fs::create_dir_all(&temp);
    let mut pieces = Vec::new();
    for (index, clip) in clips.iter().enumerate() {
        let dest = temp.join(format!("part_{index}.mp4"));
        let status = Command::new("ffmpeg")
            .args([
                "-y", "-i", &clip.path,
                "-af", "silencedetect=noise=-30dB:d=2",
                "-c", "copy",
            ])
            .arg(&dest)
            .status();
        if status.map(|s| s.success()).unwrap_or(false) && dest.exists() {
            pieces.push(dest);
        } else if Path::new(&clip.path).exists() {
            pieces.push(PathBuf::from(&clip.path));
        }
    }
    if pieces.is_empty() {
        return Err("Montaj parçası çıkmadı.".into());
    }
    let list = temp.join("clips.txt");
    let mut file = File::create(&list).map_err(|e| e.to_string())?;
    for piece in &pieces {
        let name = piece.to_string_lossy().replace('\\', "/").replace('\'', "");
        writeln!(file, "file '{name}'").ok();
    }
    let status = Command::new("ffmpeg")
        .args(["-y", "-f", "concat", "-safe", "0", "-i"])
        .arg(&list)
        .args(["-c", "copy"])
        .arg(output)
        .status()
        .map_err(|e| e.to_string())?;
    let _ = fs::remove_dir_all(&temp);
    if status.success() {
        Ok(output.to_path_buf())
    } else {
        Err("Montaj birleştirilemedi.".into())
    }
}

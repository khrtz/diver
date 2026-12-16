use diver_lib::extension_bridge::{handle_native_request, NativeEnvelope, NativeRequest};
use serde::Serialize;
use std::io::{self, Read, Write};
use std::path::PathBuf;

#[tokio::main]
async fn main() {
    if let Err(error) = run().await {
        let _ = write_message(&NativeEnvelope {
            ok: false,
            data: None,
            error: Some(error.to_string()),
        });
    }
}

async fn run() -> anyhow::Result<()> {
    let request: NativeRequest = read_message()?;
    let config_dir = locate_config_dir()?;
    let response = handle_native_request(config_dir, request).await;
    write_message(&response)?;
    Ok(())
}

fn read_message<T>() -> anyhow::Result<T>
where
    T: serde::de::DeserializeOwned,
{
    let mut length = [0_u8; 4];
    io::stdin().read_exact(&mut length)?;
    let length = u32::from_ne_bytes(length) as usize;
    let mut buffer = vec![0_u8; length];
    io::stdin().read_exact(&mut buffer)?;
    Ok(serde_json::from_slice(&buffer)?)
}

fn write_message<T>(message: &T) -> anyhow::Result<()>
where
    T: Serialize,
{
    let payload = serde_json::to_vec(message)?;
    let length = (payload.len() as u32).to_ne_bytes();
    let mut stdout = io::stdout();
    stdout.write_all(&length)?;
    stdout.write_all(&payload)?;
    stdout.flush()?;
    Ok(())
}

fn locate_config_dir() -> anyhow::Result<PathBuf> {
    if let Some(path) = std::env::var_os("DIVER_CONFIG_DIR") {
        return Ok(PathBuf::from(path));
    }

    let appdata = std::env::var_os("APPDATA")
        .map(PathBuf::from)
        .ok_or_else(|| anyhow::anyhow!("APPDATAが見つかりません"))?;
    let candidates = [
        appdata.join("com.khrtz.diver"),
        appdata.join("com.imagebox.app"),
        appdata.join("Diver"),
        appdata.join("image-app"),
    ];
    candidates
        .iter()
        .find(|path| path.join("imagebox.db").exists())
        .cloned()
        .or_else(|| candidates.first().cloned())
        .ok_or_else(|| anyhow::anyhow!("Diverの設定ディレクトリが見つかりません"))
}

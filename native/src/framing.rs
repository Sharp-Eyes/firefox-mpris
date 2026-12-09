use serde::{Serialize, de::DeserializeOwned};
use std::io;
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt};

// Firefox messages consist of 4 header bytes that declare the message length
// (matching native endianness), followed by that many bytes of JSON.

// Firefox limits host-to-extension message size to 1 MiB.
const MAX_MESSAGE_SIZE: usize = 1024 * 1024;

pub async fn read_message<R: AsyncRead + Unpin, T: DeserializeOwned>(
    input: &mut R,
) -> io::Result<Option<T>> {
    let mut header = [0u8; 4];

    // Distinguish between EOF and a truncated header.
    match input.read_exact(&mut header[..1]).await {
        Err(error) if error.kind() == io::ErrorKind::UnexpectedEof => {
            return Ok(None);
        }
        result => result?,
    };

    input.read_exact(&mut header[1..]).await?;
    let length = u32::from_ne_bytes(header) as usize;

    if length > MAX_MESSAGE_SIZE {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "Message exceeds size limit",
        ));
    }

    let mut payload = vec![0u8; length];
    input.read_exact(&mut payload).await?;

    Ok(Some(serde_json::from_slice(&payload)?))
}

pub async fn write_message<W: AsyncWrite + Unpin, T: Serialize>(
    output: &mut W,
    message: &T,
) -> io::Result<()> {
    let payload = serde_json::to_vec(message)?;

    // Firefox does NOT enforce this but it should be way more than we need.
    if payload.len() > MAX_MESSAGE_SIZE {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "Message exceeds size limit",
        ));
    }

    let header = (payload.len() as u32).to_ne_bytes();

    output.write_all(&header).await?;
    output.write_all(&payload).await?;
    output.flush().await
}

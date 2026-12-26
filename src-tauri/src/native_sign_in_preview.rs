// Debug Linux only. Never registered in release builds.
use std::{
    io::{BufRead, BufReader, Read, Write},
    net::{Ipv4Addr, TcpListener},
    process::{Command, Stdio},
    sync::Mutex,
    time::{Duration, Instant},
};
use tauri::{State, Url, WebviewWindow};

const CALLBACK: &str = "/auth/native/desktop/callback";
const AUTHORIZE: &str = "/api/v1/auth/native/authorize";
const ORIGIN: &str = "http://localhost:5173";
const HOSTED: &str = "https://dev.endless-codex.com";
fn hosted_mode() -> bool {
    option_env!("EC_DESKTOP_DEV_HOSTED") == Some("1")
}
fn expected_issuer() -> &'static str {
    if hosted_mode() { HOSTED } else { ORIGIN }
}

#[derive(Default)]
pub struct DesktopSignIn(Mutex<Option<TcpListener>>);

fn local_main(window: &WebviewWindow) -> Result<(), String> {
    if window.label() == "main"
        && window.url().ok().is_some_and(|u| {
            if hosted_mode() {
                (u.scheme() == "tauri" && u.host_str() == Some("localhost") && u.port().is_none())
                    || u.origin().ascii_serialization() == "http://tauri.localhost"
            } else {
                u.origin().ascii_serialization() == ORIGIN
            }
        })
    {
        Ok(())
    } else {
        Err("Desktop sign-in is only available from the local app.".into())
    }
}

#[tauri::command]
pub fn desktop_sign_in_listener(
    window: WebviewWindow,
    state: State<'_, DesktopSignIn>,
) -> Result<String, String> {
    local_main(&window)?;
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))
        .map_err(|_| "Cannot open a local sign-in listener.")?;
    let port = listener
        .local_addr()
        .map_err(|_| "No local listener address.")?
        .port();
    listener
        .set_nonblocking(true)
        .map_err(|_| "Cannot prepare local sign-in.")?;
    *state
        .0
        .lock()
        .map_err(|_| "Cannot prepare local sign-in.")? = Some(listener);
    Ok(format!("http://127.0.0.1:{port}{CALLBACK}"))
}

#[tauri::command]
pub async fn desktop_sign_in_browser(
    window: WebviewWindow,
    state: State<'_, DesktopSignIn>,
    authorization_url: String,
) -> Result<String, String> {
    local_main(&window)?;
    let listener = state
        .0
        .lock()
        .map_err(|_| "Sign-in listener unavailable.")?
        .take()
        .ok_or("No local sign-in attempt.")?;
    let port = listener
        .local_addr()
        .map_err(|_| "No local listener address.")?
        .port();
    let receiver = format!("http://127.0.0.1:{port}{CALLBACK}");
    let expected_state =
        browser_state(&authorization_url, &receiver).ok_or("Invalid sign-in request.")?;
    tauri::async_runtime::spawn_blocking(move || {
        let mut browser = Command::new("xdg-open")
            .arg(&authorization_url)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|_| "Couldn't open your system browser.")?;
        std::thread::spawn(move || {
            let _ = browser.wait();
        });
        wait_for_return(listener, &receiver, &expected_state)
    })
    .await
    .map_err(|_| "Desktop sign-in did not complete.")?
}

fn browser_state(address: &str, receiver: &str) -> Option<String> {
    if address.len() > 2048 {
        return None;
    }
    let url = Url::parse(address).ok()?;
    if url.origin().ascii_serialization() != expected_issuer()
        || url.path() != AUTHORIZE
        || !url.username().is_empty()
        || url.password().is_some()
        || url.fragment().is_some()
    {
        return None;
    }
    let values: Vec<_> = url.query_pairs().collect();
    let get = |key: &str| {
        values
            .iter()
            .find(|(k, _)| k == key)
            .map(|(_, value)| value.as_ref())
    };
    if values.len() != 6
        || get("client_id")? != "endless-codex-desktop"
        || get("redirect_uri")? != receiver
        || get("response_type")? != "code"
        || get("code_challenge_method")? != "S256"
        || !valid_challenge(get("code_challenge")?)
    {
        return None;
    }
    let state = get("state")?;
    valid_hex(state).then(|| state.to_owned())
}

fn valid_hex(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

fn valid_challenge(value: &str) -> bool {
    value.len() == 43
        && value
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

fn accept_target(line: &str, receiver: &str, state: &str) -> Option<String> {
    let mut parts = line.split(' ');
    if parts.next()? != "GET" {
        return None;
    }
    let query = parts.next()?.strip_prefix(CALLBACK)?.strip_prefix('?')?;
    if !matches!(parts.next()?, "HTTP/1.0" | "HTTP/1.1") || parts.next().is_some() {
        return None;
    }
    let address = format!("{receiver}?{query}");
    let url = Url::parse(&address).ok()?;
    let values: Vec<_> = url.query_pairs().collect();
    let get = |key: &str| {
        values
            .iter()
            .find(|(k, _)| k == key)
            .map(|(_, value)| value.as_ref())
    };
    if url.fragment().is_some()
        || values.len() != 3
        || get("state")? != state
        || get("iss")? != expected_issuer()
        || !valid_hex(get("code")?)
    {
        return None;
    }
    Some(address)
}

fn wait_for_return(listener: TcpListener, receiver: &str, state: &str) -> Result<String, String> {
    let end = Instant::now() + Duration::from_secs(120);
    while Instant::now() < end {
        match listener.accept() {
            Ok((mut connection, address)) if address.ip().is_loopback() => {
                let _ = connection.set_read_timeout(Some(Duration::from_millis(300)));
                let _ = connection.set_write_timeout(Some(Duration::from_millis(300)));
                let mut request = String::new();
                let arrived = BufReader::new((&mut connection).take(4096))
                    .read_line(&mut request)
                    .is_ok();
                let callback = arrived
                    .then(|| request.strip_suffix("\r\n"))
                    .flatten()
                    .and_then(|line| accept_target(line, receiver, state));
                if let Some(callback) = callback {
                    let body = "Return to the Endless Codex app to finish sign-in.";
                    let _ = write!(
                        connection,
                        "HTTP/1.1 200 OK\r\nContent-Type: text/plain; charset=utf-8\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                        body.len(),
                        body
                    );
                    return Ok(callback);
                }
                let _ = connection.write_all(
                    b"HTTP/1.1 400 Bad Request\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
                );
            }
            Ok(_) => {}
            Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => {
                std::thread::sleep(Duration::from_millis(30));
            }
            Err(_) => return Err("Local sign-in listener failed.".into()),
        }
    }
    Err("Desktop sign-in timed out. Start again in the app.".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn real_listener_rejects_the_wrong_state_then_accepts_the_browser_return() {
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        listener.set_nonblocking(true).unwrap();
        let address = listener.local_addr().unwrap();
        let receiver = format!("http://{address}{CALLBACK}");
        let state = "a".repeat(64);
        let code = "b".repeat(64);
        let wait = {
            let receiver = receiver.clone();
            let state = state.clone();
            std::thread::spawn(move || wait_for_return(listener, &receiver, &state).unwrap())
        };
        for (candidate, status) in [("c".repeat(64), "400"), (state.clone(), "200")] {
            let mut socket = std::net::TcpStream::connect(address).unwrap();
            socket
                .set_read_timeout(Some(Duration::from_secs(2)))
                .unwrap();
            write!(socket, "GET {CALLBACK}?code={code}&state={candidate}&iss=http%3A%2F%2Flocalhost%3A5173 HTTP/1.1\r\n\r\n").unwrap();
            let mut response = String::new();
            socket.read_to_string(&mut response).unwrap();
            assert!(response.starts_with(&format!("HTTP/1.1 {status}")));
        }
        assert!(wait.join().unwrap().starts_with(&receiver));
    }

    #[test]
    fn only_the_expected_loopback_callback_is_accepted() {
        let state = "a".repeat(64);
        let code = "b".repeat(64);
        let receiver = "http://127.0.0.1:49152/auth/native/desktop/callback";
        let good = format!(
            "GET {CALLBACK}?code={code}&state={state}&iss=http%3A%2F%2Flocalhost%3A5173 HTTP/1.1"
        );
        assert!(accept_target(&good, receiver, &state).is_some());
        assert!(accept_target(&good, receiver, &"c".repeat(64)).is_none());
        assert!(accept_target(&good.replace(CALLBACK, "/"), receiver, &state).is_none());
        assert!(accept_target(&good.replace("code=", "extra=1&code="), receiver, &state).is_none());
    }
}

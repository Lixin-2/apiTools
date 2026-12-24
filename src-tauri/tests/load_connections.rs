use apitools_core::http_client::{execute_load, load_test_agent, FormPart};
use axum::{
    body::Bytes,
    extract::{ConnectInfo, State},
    http::{HeaderMap, Method},
    routing::any,
    Router,
};
use std::{
    collections::{BTreeMap, HashSet},
    net::SocketAddr,
    sync::{Arc, Mutex},
};

#[derive(Default)]
struct Observed {
    peers: HashSet<SocketAddr>,
    count: usize,
}

async fn receive(
    State(observed): State<Arc<Mutex<Observed>>>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    method: Method,
    headers: HeaderMap,
    body: Bytes,
) -> &'static str {
    if method == Method::GET {
        assert!(body.is_empty());
    } else if headers
        .get("content-type")
        .is_some_and(|v| v.as_bytes().starts_with(b"multipart/"))
    {
        assert!(body.windows(13).any(|s| s == b"name=\"sample\""));
    } else {
        assert_eq!(&body[..], b"{\"test\":true}");
    }
    let mut observed = observed.lock().unwrap();
    observed.peers.insert(peer);
    observed.count += 1;
    "received"
}

// Only this process's ephemeral loopback listener is ever contacted.
async fn check_reuse(requests: usize, workers: usize) {
    let observed = Arc::new(Mutex::new(Observed::default()));
    let app = Router::new()
        .route("/", any(receive))
        .with_state(observed.clone());
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}/", listener.local_addr().unwrap());
    let server = tokio::spawn(async move {
        axum::serve(
            listener,
            app.into_make_service_with_connect_info::<SocketAddr>(),
        )
        .await
        .unwrap();
    });
    let agent = load_test_agent(Some(5_000), workers);
    let mut joins = Vec::new();
    for n in 0..workers {
        let client = agent.clone();
        let url = url.clone();
        joins.push(tokio::task::spawn_blocking(move || {
            let headers = BTreeMap::new();
            let parts = [FormPart {
                name: "sample".into(),
                value: Some("ok".into()),
                file_path: None,
                file_name: None,
                mime: None,
            }];
            for i in (n..requests).step_by(workers) {
                let (method, payload, parts): (_, _, &[FormPart]) = match i % 3 {
                    0 => ("GET", None, &[]),
                    1 => ("POST", Some(br#"{"test":true}"#.to_vec()), &[]),
                    _ => ("POST", None, &parts),
                };
                let response = execute_load(&client, method, &url, &headers, payload, parts);
                assert_eq!(response.status, 200, "{:?}", response.error);
                assert_eq!(response.body, "received");
            }
        }));
    }
    for j in joins {
        j.await.unwrap();
    }
    let got = observed.lock().unwrap();
    eprintln!(
        "requests={}, TCP connections={}, workers={workers}",
        got.count,
        got.peers.len()
    );
    assert_eq!(got.count, requests);
    assert!(got.peers.len() <= workers);
    server.abort();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn worker_paths_reuse_tcp_connections() {
    check_reuse(120, 4).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
#[ignore = "explicit loopback soak test"]
async fn above_default_macos_ephemeral_port_range() {
    check_reuse(20_000, 8).await;
}

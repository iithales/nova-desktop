fn main() -> std::io::Result<()> {
    std::fs::write(
        concat!(env!("CARGO_MANIFEST_DIR"), "/protocol/client.ts"),
        ccf_server::protocol::typescript(),
    )
}

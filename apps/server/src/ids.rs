use rand::Rng;

const CODE_ALPHABET: &[u8] = b"abcdefghijkmnopqrstuvwxyz23456789";

pub fn random_code(len: usize) -> String {
    let mut rng = rand::thread_rng();
    let mut out = String::with_capacity(len);
    for _ in 0..len {
        let index = rng.gen_range(0..CODE_ALPHABET.len());
        let byte = CODE_ALPHABET.get(index).copied().unwrap_or(b'a');
        out.push(byte as char);
    }
    out
}

pub fn is_unique_violation(err: &sqlx::Error) -> bool {
    match err {
        sqlx::Error::Database(db) => db.code().as_deref() == Some("23505"),
        _ => false,
    }
}

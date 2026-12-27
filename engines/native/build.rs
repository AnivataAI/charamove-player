//! The library's own name, which a program linked to it asks for: found beside the program, not where it was built.

fn main() {
    println!("cargo:rerun-if-changed=build.rs");
    match std::env::var("CARGO_CFG_TARGET_VENDOR").as_deref() {
        Ok("apple") => println!("cargo:rustc-cdylib-link-arg=-Wl,-install_name,@rpath/libcharamove_player.dylib"),
        _ if std::env::var("CARGO_CFG_TARGET_OS").is_ok_and(|os| os == "linux" || os == "android") => {
            println!("cargo:rustc-cdylib-link-arg=-Wl,-soname,libcharamove_player.so")
        }
        _ => {}
    }
}

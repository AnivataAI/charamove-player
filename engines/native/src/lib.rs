//! Charamove Player's native core (`myriad_figure_player::FigureCore`) behind a C interface, for a game engine's plugin
//! or any program that can call C. The interface is include/charamove_player.h, with what a host has to know of
//! errors, memory and threads; this file is its functions, one for one. Nothing here is any engine's.

use std::cell::RefCell;
use std::ffi::{CStr, CString, c_char};
use std::panic::{AssertUnwindSafe, catch_unwind};

mod abi;
mod figure;

use abi::{BAD_PACKAGE, BROKEN, INVALID_ARGUMENT, OK, Status};
use figure::{Figure, c_text, parameters};
use myriad_figure_player::RigError;

#[cfg(not(panic = "unwind"))]
compile_error!("a panic is caught at the interface: build with panic = \"unwind\"");

thread_local! {
    /// Why this thread's last failed call failed (`charamove_last_error`).
    static LAST_ERROR: RefCell<Option<CString>> = const { RefCell::new(None) };
}

/// A call that failed: its status and the reason.
struct Failure(Status, String);

type Outcome = Result<(), Failure>;

fn invalid(why: &str) -> Failure {
    Failure(INVALID_ARGUMENT, why.to_owned())
}

impl From<RigError> for Failure {
    fn from(error: RigError) -> Failure {
        Failure(BAD_PACKAGE, format!("not a figure package this player reads: {error}"))
    }
}

/// A call's status for C, its reason kept for `charamove_last_error` when it failed.
fn answered(outcome: Outcome) -> Status {
    let Err(Failure(status, why)) = outcome else { return OK };
    let why = c_text(&why);
    // (Not there while the thread is ending: the status says enough.)
    let _ = LAST_ERROR.try_with(|last| last.replace(Some(why)));
    status
}

/// `call`, a panic in it caught and told as `BROKEN`: none crosses into C.
fn caught(call: impl FnOnce() -> Outcome) -> Outcome {
    catch_unwind(AssertUnwindSafe(call)).unwrap_or_else(|payload| {
        let why = payload.downcast_ref::<&str>().map(|s| (*s).to_owned()).or_else(|| payload.downcast_ref::<String>().cloned());
        // (Dropping what was thrown could throw again.)
        std::mem::forget(payload);
        Err(Failure(BROKEN, format!("a fault inside the player: {}", why.as_deref().unwrap_or("of no known reason"))))
    })
}

/// `call` on the figure at `figure`. A panic in it leaves her broken: she may be half changed, so nothing is asked of her
/// again.
///
/// # Safety
/// `figure` is null or a figure `charamove_read` made, not freed, and no other thread is in a call on it.
unsafe fn on(figure: *mut Figure, call: impl FnOnce(&mut Figure) -> Outcome) -> Status {
    let Some(figure) = (unsafe { figure.as_mut() }) else { return answered(Err(invalid("the figure is NULL"))) };
    if figure.broken {
        return answered(Err(Failure(BROKEN, "the figure broke in an earlier call and can only be freed".to_owned())));
    }
    let outcome = caught(|| call(figure));
    figure.broken = matches!(outcome, Err(Failure(BROKEN, _)));
    answered(outcome)
}

/// The bytes C gives.
///
/// # Safety
/// `bytes` is null or points to `size` bytes that stay as they are for `'a`.
unsafe fn given<'a>(bytes: *const u8, size: usize, what: &str) -> Result<&'a [u8], Failure> {
    if bytes.is_null() {
        return Err(invalid(&format!("{what} is NULL")));
    }
    if isize::try_from(size).is_err() {
        return Err(invalid(&format!("{what} is larger than memory")));
    }
    Ok(unsafe { std::slice::from_raw_parts(bytes, size) })
}

/// Where C wants an answer written.
///
/// # Safety
/// `out` is null or may be written.
unsafe fn write<T>(out: *mut T, value: impl FnOnce() -> T) -> Outcome {
    if out.is_null() {
        return Err(invalid("the pointer to write to is NULL"));
    }
    let value = value();
    unsafe { out.write(value) };
    Ok(())
}

fn number(index: u32) -> Result<&'static str, Failure> {
    let names = &parameters().number_names;
    names.get(index as usize).map(String::as_str).ok_or_else(|| invalid(&format!("no number {index}: there are {}", names.len())))
}

fn switch(index: u32) -> Result<&'static str, Failure> {
    let names = &parameters().switch_names;
    names.get(index as usize).map(String::as_str).ok_or_else(|| invalid(&format!("no switch {index}: there are {}", names.len())))
}

fn finite(values: &[f64]) -> Outcome {
    if values.iter().all(|v| v.is_finite()) { Ok(()) } else { Err(invalid("a number that is not finite")) }
}

#[unsafe(no_mangle)]
pub extern "C" fn charamove_abi_version() -> u32 {
    abi::ABI_VERSION
}

#[unsafe(no_mangle)]
pub extern "C" fn charamove_version() -> *const c_char {
    static VERSION: std::sync::LazyLock<CString> = std::sync::LazyLock::new(|| c_text(myriad_figure_player::VERSION));
    VERSION.as_ptr()
}

#[unsafe(no_mangle)]
pub extern "C" fn charamove_last_error() -> *const c_char {
    LAST_ERROR.try_with(|last| last.borrow().as_ref().map(|why| why.as_ptr())).ok().flatten().unwrap_or(c"".as_ptr())
}

/// A list that does not change, for C: its first element and how many.
///
/// # Safety
/// `out` is null or may be written.
unsafe fn listed<T: 'static>(out: *mut *const T, list: impl FnOnce() -> &'static [T]) -> u32 {
    let mut count = 0;
    answered(caught(|| {
        let list = list();
        unsafe { write(out, || list.as_ptr()) }?;
        count = u32::try_from(list.len()).expect("a short list");
        Ok(())
    }));
    count
}

/// # Safety
/// `numbers` is null or may be written.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn charamove_numbers(numbers: *mut *const abi::Number) -> u32 {
    unsafe { listed(numbers, || &parameters().numbers) }
}

/// # Safety
/// `switches` is null or may be written.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn charamove_switches(switches: *mut *const abi::Switch) -> u32 {
    unsafe { listed(switches, || &parameters().switches) }
}

/// # Safety
/// `names` is null or may be written.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn charamove_unsupported(names: *mut *const *const c_char) -> u32 {
    unsafe { listed(names, || &parameters().unsupported) }
}

/// Where `name` is in a list of names, -1 for none.
///
/// # Safety
/// `name` is null or text ended by a zero byte.
unsafe fn found(name: *const c_char, names: impl FnOnce() -> &'static [String]) -> i32 {
    let mut at = -1;
    answered(caught(|| {
        if name.is_null() {
            return Err(invalid("the name is NULL"));
        }
        let name = unsafe { CStr::from_ptr(name) };
        let index = names().iter().position(|n| n.as_bytes() == name.to_bytes());
        at = index.map(|i| i as i32).ok_or_else(|| invalid(&format!("nothing is called {name:?}")))?;
        Ok(())
    }));
    at
}

/// # Safety
/// `name` is null or text ended by a zero byte.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn charamove_number_index(name: *const c_char) -> i32 {
    unsafe { found(name, || &parameters().number_names) }
}

/// # Safety
/// `name` is null or text ended by a zero byte.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn charamove_switch_index(name: *const c_char) -> i32 {
    unsafe { found(name, || &parameters().switch_names) }
}

/// # Safety
/// `manifest` and `atlas_png` are null or point to as many bytes as said; `figure` is null or may be written.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn charamove_read(manifest: *const u8, manifest_size: usize, atlas_png: *const u8, atlas_png_size: usize, seed: u64, figure: *mut *mut Figure) -> Status {
    answered(caught(|| {
        unsafe { write(figure, std::ptr::null_mut) }?;
        let (manifest, atlas_png) = unsafe { (given(manifest, manifest_size, "the manifest")?, given(atlas_png, atlas_png_size, "the atlas")?) };
        let read = Box::new(Figure::read(manifest, atlas_png, seed)?);
        unsafe { write(figure, || Box::into_raw(read)) }
    }))
}

/// # Safety
/// As `on`; `manifest` and `atlas_png` are null or point to as many bytes as said.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn charamove_replace(figure: *mut Figure, manifest: *const u8, manifest_size: usize, atlas_png: *const u8, atlas_png_size: usize) -> Status {
    unsafe {
        on(figure, |f| {
            let (manifest, atlas_png) = (given(manifest, manifest_size, "the manifest")?, given(atlas_png, atlas_png_size, "the atlas")?);
            Ok(f.replace(manifest, atlas_png)?)
        })
    }
}

/// # Safety
/// As `on`; the figure is not used again.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn charamove_free(figure: *mut Figure) {
    if !figure.is_null() {
        answered(caught(|| {
            drop(unsafe { Box::from_raw(figure) });
            Ok(())
        }));
    }
}

/// # Safety
/// As `on`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn charamove_set(figure: *mut Figure, index: u32, value: f32) -> Status {
    unsafe {
        on(figure, |f| {
            let name = number(index)?;
            finite(&[value.into()])?;
            f.core().set(name, value);
            Ok(())
        })
    }
}

/// # Safety
/// As `on`; `value` is null or may be written.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn charamove_get(figure: *mut Figure, index: u32, value: *mut f32) -> Status {
    unsafe {
        on(figure, |f| {
            let name = number(index)?;
            write(value, || f.core().get(name).expect("a number of the list"))
        })
    }
}

/// # Safety
/// As `on`; `value` is null or may be written.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn charamove_get_current(figure: *mut Figure, index: u32, value: *mut f32) -> Status {
    unsafe {
        on(figure, |f| {
            let name = number(index)?;
            write(value, || f.core().current(name).expect("a number of the list"))
        })
    }
}

/// # Safety
/// As `on`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn charamove_rest(figure: *mut Figure) -> Status {
    unsafe {
        on(figure, |f| {
            f.core().rest();
            Ok(())
        })
    }
}

/// # Safety
/// As `on`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn charamove_set_switch(figure: *mut Figure, which: u32, value: u32) -> Status {
    unsafe {
        on(figure, |f| {
            f.core().set_switch(switch(which)?, value != 0);
            Ok(())
        })
    }
}

/// # Safety
/// As `on`; `value` is null or may be written.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn charamove_get_switch(figure: *mut Figure, which: u32, value: *mut u32) -> Status {
    unsafe {
        on(figure, |f| {
            let name = switch(which)?;
            write(value, || u32::from(f.core().switch(name).expect("a switch of the list")))
        })
    }
}

/// # Safety
/// As `on`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn charamove_set_pointer(figure: *mut Figure, x: f64, y: f64, inside: u32) -> Status {
    unsafe {
        on(figure, |f| {
            finite(&[x, y])?;
            f.core().set_pointer(x, y, inside != 0);
            Ok(())
        })
    }
}

/// # Safety
/// As `on`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn charamove_blink(figure: *mut Figure) -> Status {
    unsafe {
        on(figure, |f| {
            f.core().blink_now();
            Ok(())
        })
    }
}

/// # Safety
/// As `on`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn charamove_set_blink(figure: *mut Figure, left: f32, right: f32) -> Status {
    unsafe {
        on(figure, |f| {
            finite(&[left.into(), right.into()])?;
            f.core().set_blink(left, right);
            Ok(())
        })
    }
}

/// # Safety
/// As `on`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn charamove_set_loop(figure: *mut Figure, seconds: f64) -> Status {
    unsafe {
        on(figure, |f| {
            finite(&[seconds])?;
            f.core().set_loop(Some(seconds));
            Ok(())
        })
    }
}

/// # Safety
/// As `on`; `limit` is null or may be written.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn charamove_body_lift_limit(figure: *mut Figure, limit: *mut f32) -> Status {
    unsafe { on(figure, |f| write(limit, || f.core().body_lift_limit() as f32)) }
}

/// # Safety
/// As `on`; `layout` is null or may be written.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn charamove_layout(figure: *mut Figure, layout: *mut abi::Layout) -> Status {
    unsafe { on(figure, |f| write(layout, || f.layout())) }
}

/// # Safety
/// As `on`; `frame` is null or may be written.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn charamove_step(figure: *mut Figure, seconds: f64, frame: *mut abi::Frame) -> Status {
    unsafe {
        on(figure, |f| {
            finite(&[seconds])?;
            write(frame, || f.step(seconds))
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn last_error() -> String {
        unsafe { CStr::from_ptr(charamove_last_error()) }.to_str().unwrap().to_owned()
    }

    fn test_figure() -> *mut Figure {
        let file = |name: &str| std::fs::read(format!("{}/../../src/fixtures/test-figure/{name}", env!("CARGO_MANIFEST_DIR"))).unwrap();
        let (manifest, atlas) = (file("manifest.json"), file("atlas.png"));
        let mut figure = std::ptr::null_mut();
        assert_eq!(unsafe { charamove_read(manifest.as_ptr(), manifest.len(), atlas.as_ptr(), atlas.len(), 1, &mut figure) }, OK);
        figure
    }

    /// A fault while she is asked something is a status and a reason, and she answers nothing after it; another figure
    /// goes on.
    #[test]
    fn a_panic_stays_inside_and_breaks_only_its_figure() {
        let (figure, other) = (test_figure(), test_figure());
        assert_eq!(unsafe { on(figure, |_| panic!("on purpose, {}", 1)) }, BROKEN);
        assert_eq!(last_error(), "a fault inside the player: on purpose, 1");
        assert_eq!(unsafe { on(other, |_| Ok(())) }, OK);
        assert_eq!(last_error(), "a fault inside the player: on purpose, 1", "a call that succeeds leaves it");
        assert_eq!(unsafe { charamove_set(figure, 0, 0.5) }, BROKEN);
        assert_eq!(last_error(), "the figure broke in an earlier call and can only be freed");
        assert_eq!(unsafe { charamove_set(other, 0, 0.5) }, OK);
        unsafe {
            charamove_free(figure);
            charamove_free(other);
        }
    }

    /// Each thread is told its own failures.
    #[test]
    fn the_last_error_is_the_threads_own() {
        std::thread::spawn(|| {
            assert_eq!(last_error(), "");
            assert_eq!(unsafe { charamove_rest(std::ptr::null_mut()) }, INVALID_ARGUMENT);
            assert_eq!(last_error(), "the figure is NULL");
            std::thread::spawn(|| assert_eq!(last_error(), "")).join().unwrap();
        })
        .join()
        .unwrap();
    }
}

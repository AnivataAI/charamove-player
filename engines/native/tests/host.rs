//! The interface from its other side: tests/host.c, compiled here against include/charamove_player.h and linked to the
//! library, does as a script says and writes down all it is handed; the same script asked of the core in Rust writes
//! the same, number for number.
//!
//! The figures are the two drawn for the repository's tests. `CHARAMOVE_PACKAGES`, folders set apart as the system's
//! `PATH` is, takes others in their place. `CC` names another C compiler than `cc` (Windows: `clang`).

use std::fmt::Write as _;
use std::path::{Path, PathBuf};
use std::process::Command;

use myriad_figure_player::frame::{ByFace, Channel, Clip, DrawKind, FigureCore, Frame, UNSUPPORTED, UNSUPPORTED_NUMBERS};
use myriad_figure_player::Side;

/// The interface's types as the library has them.
#[allow(dead_code)]
#[path = "../src/abi.rs"]
mod abi;

const HERE: &str = env!("CARGO_MANIFEST_DIR");

/// Where Cargo leaves the library for this test.
fn built() -> PathBuf {
    std::env::current_exe().unwrap().parent().unwrap().to_owned()
}

fn compiler() -> Command {
    Command::new(std::env::var("CC").unwrap_or_else(|_| if cfg!(windows) { "clang" } else { "cc" }.to_owned()))
}

fn run(command: &mut Command) {
    let done = command.output().unwrap_or_else(|e| panic!("{command:?}: {e}"));
    assert!(done.status.success(), "{command:?}: {}\n{}{}", done.status, String::from_utf8_lossy(&done.stdout), String::from_utf8_lossy(&done.stderr));
}

/// The C host, compiled into `folder`.
fn host(folder: &Path) -> PathBuf {
    let program = folder.join(if cfg!(windows) { "host.exe" } else { "host" });
    let library = built();
    let mut c = compiler();
    c.args(["-std=c99", "-Wall", "-Wextra", "-Werror", "-pedantic", "-O1", "-I"]).arg(format!("{HERE}/include")).arg(format!("{HERE}/tests/host.c")).arg("-o").arg(&program);
    if cfg!(windows) {
        c.arg("-D_CRT_SECURE_NO_WARNINGS").arg(library.join("charamove_player.dll.lib"));
    } else {
        c.arg("-L").arg(&library).arg("-lcharamove_player").arg(format!("-Wl,-rpath,{}", library.display()));
    }
    run(&mut c);
    program
}

/// What each figure is asked, and in what order: two at once, each on its own, one of them changing into the other's
/// package; every number moved on its own, together and back to rest, every switch turned, over long and short steps.
fn script() -> String {
    let manifest: serde_json::Value = serde_json::from_str(include_str!("../../../docs/driver.json")).unwrap();
    let numbers: Vec<(&str, f64, f64)> = manifest["numbers"].as_array().unwrap().iter().map(|n| (n["name"].as_str().unwrap(), n["min"].as_f64().unwrap(), n["max"].as_f64().unwrap())).collect();
    let mut s = String::from("read 0 0 1\nread 1 1 2\nvalues 0\nvalues 1\nstep 0 0.016\nstep 1 0.02\n");
    s += "switch 0 autoBlink 1\nswitch 0 idleSway 1\nswitch 1 followPointer 1\npointer 1 0.7 -0.4 1\nblink 1\n";
    for i in 0..12 {
        writeln!(s, "step 0 {}\nstep 1 0.0166667", [0.0166667, 0.12, 0.7, 0.001][i % 4]).unwrap();
    }
    // Ten at a time, one way and the other: every number at both ends of its range, on both figures.
    for (i, some) in numbers.chunks(10).enumerate() {
        writeln!(s, "rest {}", i % 2).unwrap();
        for (figure, high) in [(0, true), (1, false)] {
            for (name, min, max) in some {
                writeln!(s, "set {figure} {name} {}", if high { max } else { min }).unwrap();
            }
        }
        for _ in 0..3 {
            s += "step 0 0.1\nstep 1 0.15\n";
        }
        s += "values 0\n";
    }
    // Turned far with a brow up, crying, speaking: her redraws, her clips, her tears and her painted mouth.
    s += "rest 0\nrest 1\nlids 1 0.3 0.8\npointer 1 0 0 0\nloop 0 3.4\n";
    for (name, value) in [("headYaw", 0.9), ("browLift", 1.0), ("jaw", 0.6), ("mouthWide", 0.4), ("eyeCry", 1.0), ("torsoTurn", -0.5)] {
        assert!(numbers.iter().any(|n| n.0 == name), "no {name}");
        writeln!(s, "set 0 {name} {value}\nset 1 {name} {}", -value).unwrap();
    }
    for _ in 0..8 {
        s += "step 0 0.0333333\nstep 1 0.0333333\n";
    }
    s += "replace 0 1 0\nstep 0 0.0166667\nstep 1 0.0166667\n";
    for switch in manifest["switches"].as_array().unwrap() {
        writeln!(s, "switch 0 {} 0", switch["name"].as_str().unwrap()).unwrap();
    }
    s += "values 0\nfree 1\nloop 0 0\nstep 0 0.05\nread 1 0 9\nstep 1 0.0166667\nstep 0 0.05\nfree 0\nfree 1\n";
    s
}

/// `values`' bits, as the C host writes them.
fn bits(values: &[f32]) -> String {
    let mut s = String::with_capacity(9 * values.len());
    for v in values {
        write!(s, " {:08x}", v.to_bits()).unwrap();
    }
    s
}

fn hash(bytes: &[u8]) -> String {
    format!(" {:016x}", bytes.iter().fold(0xcbf2_9ce4_8422_2325u64, |h, b| (h ^ u64::from(*b)).wrapping_mul(0x100_0000_01b3)))
}

/// `write_shapes` of the C host.
fn write_shapes(s: &mut String) -> std::fmt::Result {
    macro_rules! shapes {
        ($($shape:ident { $($field:ident)* })*) => {
            $(
                writeln!(s, "shape {} {}", stringify!($shape), std::mem::size_of::<abi::$shape>())?;
                $(writeln!(s, "field {} {}", stringify!($field), std::mem::offset_of!(abi::$shape, $field))?;)*
            )*
        };
    }
    shapes! {
        Number { name rest min max unsupported }
        Switch { name rest reserved }
        Layer { name role side first_vertex vertex_count first_index index_count atlas reserved }
        NeckFade { layer fade_start fade_end left right atlas columns }
        CryingEye { layer atlas }
        Layout { atlas uvs indices layers star atlas_width atlas_height vertex_count index_count layer_count star_size canvas_width canvas_height bottom_fade neck crying }
        MaskDraw { layer channel first_index index_count weight }
        Draw { layer kind first_index index_count opacity tint clip crown_start crown_end crown_atlas_y crown_atlas_height by_face painted neck_fade }
        Glint { layer after corners tint opacity }
        Patch { pixels x y width height }
        Frame { positions masks draws glints patch vertex_count mask_count draw_count glint_count missing cry_time cry reserved time }
    }
    Ok(())
}

fn write_layout(s: &mut String, core: &FigureCore) -> std::fmt::Result {
    let l = core.layout();
    writeln!(s, "atlas {} {}{}", l.atlas_width, l.atlas_height, hash(&l.atlas))?;
    writeln!(s, "star {}{}", l.star_size, hash(&l.star))?;
    writeln!(s, "canvas{}{}", bits(&l.canvas), bits(&[l.bottom_fade.unwrap_or(0.0)]))?;
    for (i, uv) in l.uvs.iter().enumerate() {
        writeln!(s, "uv {i}{}", bits(uv))?;
    }
    for (i, index) in l.indices.iter().enumerate() {
        writeln!(s, "index {i} {index}")?;
    }
    for (i, layer) in l.layers.iter().enumerate() {
        let side = match layer.side {
            None => "none",
            Some(Side::Left) => "left",
            Some(Side::Right) => "right",
        };
        let (first, count) = layer.vertices.as_ref().map_or((0, 0), |v| (v.start, v.end - v.start));
        let triangles = &layer.triangles;
        writeln!(s, "layer {i} {} {} {side} {first} {count} {} {}{}", layer.name, layer.role, triangles.start, triangles.end - triangles.start, bits(&layer.atlas))?;
    }
    if let Some(n) = &l.neck {
        writeln!(s, "neck {}{}{}{}", n.layer, bits(&[n.fade_start, n.fade_end, n.left, n.right]), bits(&n.atlas), bits(n.columns.as_flattened()))?;
    }
    for (eye, crying) in l.crying.iter().enumerate() {
        if let Some((layer, atlas)) = crying {
            writeln!(s, "crying {eye} {layer}{}", bits(atlas))?;
        }
    }
    Ok(())
}

fn write_frame(s: &mut String, f: &Frame) -> std::fmt::Result {
    writeln!(s, "frame {:016x}{}", f.time.to_bits(), bits(&f.cry))?;
    for (i, at) in f.positions.iter().enumerate() {
        writeln!(s, "at {i}{}", bits(at))?;
    }
    for m in &f.masks {
        let channel = match m.channel {
            Channel::LeftEye => "left-eye",
            Channel::RightEye => "right-eye",
            Channel::FaceSilhouette => "silhouette",
            Channel::FaceCoverage => "coverage",
        };
        for run in &m.triangles {
            writeln!(s, "mask {} {channel} {} {}{}", m.layer, run.start, run.end - run.start, bits(&[m.weight]))?;
        }
    }
    for d in &f.draws {
        let kind = match d.kind {
            DrawKind::Own => "own",
            DrawKind::Behind => "behind",
            DrawKind::Crown => "crown",
            DrawKind::BrowOverHair => "brow-over-hair",
        };
        let (clip, band) = match d.clip {
            Clip::None => ("none", [0.0; 4]),
            Clip::Eye(Side::Left) => ("left-eye", [0.0; 4]),
            Clip::Eye(Side::Right) => ("right-eye", [0.0; 4]),
            Clip::Crown { start, end, atlas_y, atlas_h } => ("crown", [start, end, atlas_y, atlas_h]),
            Clip::FaceCoverage => ("coverage", [0.0; 4]),
        };
        let (by_face, painted) = match d.by_face {
            None => ("anywhere", 0.0),
            Some(ByFace::On { painted }) => ("on", painted),
            Some(ByFace::Past { painted }) => ("past", painted),
        };
        let (start, count) = (d.triangles.start, d.triangles.end - d.triangles.start);
        let neck = u32::from(d.neck_fade);
        writeln!(s, "draw {} {kind} {start} {count}{}{} {clip}{} {by_face}{} {neck}", d.layer, bits(&[d.opacity]), bits(&d.tint), bits(&band), bits(&[painted]))?;
    }
    for g in &f.glints {
        writeln!(s, "glint {} {}{}{}{}", g.layer, g.after, bits(g.corners.as_flattened()), bits(&g.tint), bits(&[g.opacity]))?;
    }
    if let Some(p) = &f.atlas_patch {
        let [x, y, w, h] = p.block;
        assert_eq!(p.pixels.len(), (w * h * 4) as usize);
        writeln!(s, "patch {x} {y} {w} {h}{}", hash(&p.pixels))?;
    }
    for part in UNSUPPORTED.iter().filter(|part| f.missing.contains(part)) {
        writeln!(s, "missing {part}")?;
    }
    Ok(())
}

/// The script asked of the core: what the C host should have written.
fn asked(script: &str, packages: &[PathBuf]) -> Result<String, std::fmt::Error> {
    let manifest: serde_json::Value = serde_json::from_str(include_str!("../../../docs/driver.json")).unwrap();
    let (numbers, switches) = (manifest["numbers"].as_array().unwrap(), manifest["switches"].as_array().unwrap());
    let mut s = format!("version {}\n", myriad_figure_player::VERSION);
    write_shapes(&mut s)?;
    for (i, n) in numbers.iter().enumerate() {
        let name = n["name"].as_str().unwrap();
        let range = ["rest", "min", "max"].map(|of| n[of].as_f64().unwrap() as f32);
        writeln!(s, "number {i} {name}{} {}", bits(&range), u32::from(UNSUPPORTED_NUMBERS.contains(&name)))?;
    }
    for (i, w) in switches.iter().enumerate() {
        writeln!(s, "switch {i} {} {}", w["name"].as_str().unwrap(), u32::from(w["rest"].as_bool().unwrap()))?;
    }
    for part in UNSUPPORTED {
        writeln!(s, "unsupported {part}")?;
    }
    let read = |package: &str| ["manifest.json", "atlas.png"].map(|name| std::fs::read(packages[package.parse::<usize>().unwrap()].join(name)).unwrap());
    let mut figures: [Option<FigureCore>; 4] = [const { None }; 4];
    for line in script.lines() {
        let words: Vec<&str> = line.split(' ').collect();
        writeln!(s, "{} {}", words[0], words[1])?;
        let slot = &mut figures[words[1].parse::<usize>().unwrap()];
        let real = |i: usize| words[i].parse::<f64>().unwrap();
        if words[0] == "read" {
            let [manifest, atlas] = read(words[2]);
            write_layout(&mut s, slot.insert(FigureCore::read_for_frames(&manifest, &atlas, words[3].parse().unwrap()).unwrap()))?;
            continue;
        }
        let core = slot.as_mut().unwrap();
        match words[0] {
            "replace" => {
                let [manifest, atlas] = read(words[2]);
                core.replace(&manifest, &atlas).unwrap();
                write_layout(&mut s, core)?;
            }
            "set" => assert!(core.set(words[2], real(3) as f32)),
            "switch" => assert!(core.set_switch(words[2], words[3] == "1")),
            "rest" => core.rest(),
            "pointer" => core.set_pointer(real(2), real(3), words[4] == "1"),
            "blink" => core.blink_now(),
            "lids" => core.set_blink(real(2) as f32, real(3) as f32),
            "loop" => core.set_loop(Some(real(2))),
            "step" => write_frame(&mut s, &core.step(real(2)))?,
            "values" => {
                for n in numbers.iter().map(|n| n["name"].as_str().unwrap()) {
                    writeln!(s, "value {n}{}", bits(&[core.get(n).unwrap(), core.current(n).unwrap()]))?;
                }
                for w in switches.iter().map(|w| w["name"].as_str().unwrap()) {
                    writeln!(s, "stands {w} {}", u32::from(core.switch(w).unwrap()))?;
                }
                writeln!(s, "lift{}", bits(&[core.body_lift_limit() as f32]))?;
            }
            "free" => *slot = None,
            other => panic!("{other}"),
        }
    }
    Ok(s)
}

#[test]
fn a_host_in_c_is_handed_what_the_core_says() {
    let given = std::env::var_os("CHARAMOVE_PACKAGES");
    let packages: Vec<PathBuf> = match &given {
        Some(folders) => std::env::split_paths(folders).collect(),
        None => ["src/fixtures/test-figure", "rust/fixtures/bake-figure"].map(|p| Path::new(HERE).join("../..").join(p)).to_vec(),
    };
    assert_eq!(packages.len(), 2, "the script moves two figures");
    let folder = Path::new(env!("CARGO_TARGET_TMPDIR"));
    let (at, out) = (folder.join("script.txt"), folder.join("host.txt"));
    let script = script();
    std::fs::write(&at, &script).unwrap();
    let mut c = Command::new(host(folder));
    c.arg(&at).arg(&out).args(&packages);
    if cfg!(windows) {
        // Found on the path there.
        let path = std::env::var_os("PATH").unwrap_or_default();
        c.env("PATH", std::env::join_paths(std::iter::once(built()).chain(std::env::split_paths(&path))).unwrap());
    }
    run(&mut c);
    let told = std::fs::read_to_string(&out).unwrap();
    std::fs::remove_file(&out).unwrap();
    let asked = asked(&script, &packages).unwrap();
    for (i, (c, rust)) in told.lines().zip(asked.lines()).enumerate() {
        assert_eq!(c, rust, "line {i}, the C host's first");
    }
    assert_eq!(told.lines().count(), asked.lines().count());
    // (The tests' figures have no glint, painted mouth, neck fade or crying eye: src/figure.rs tests those by hand.)
    let held = |line: &str| told.lines().filter(|l| l.starts_with(line)).count();
    let seen: Vec<(&str, usize)> = ["frame ", "at ", "mask ", "draw ", "glint ", "patch ", "neck ", "crying ", "missing "].map(|l| (l, held(l))).to_vec();
    eprintln!("{} lines the same: {seen:?}", told.lines().count());
    for (line, count) in &seen[..4] {
        assert!(*count > 0, "no {line}");
    }
}

/// An engine's plugin may be C++ (its own rules: no implicit casts, `extern "C"`).
#[test]
fn the_header_is_cpp_too() {
    let source = Path::new(env!("CARGO_TARGET_TMPDIR")).join("header.cpp");
    std::fs::write(&source, "#include \"charamove_player.h\"\nint main() { return charamove_abi_version() == CHARAMOVE_ABI_VERSION ? 0 : 1; }\n").unwrap();
    run(compiler().args(["-x", "c++", "-std=c++17", "-Wall", "-Wextra", "-Werror", "-pedantic", "-fsyntax-only", "-I"]).arg(format!("{HERE}/include")).arg(&source));
}

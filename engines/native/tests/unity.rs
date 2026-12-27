//! The Unity package's declarations (engines/unity/Runtime/Native.cs) held to the header: every constant, every struct's
//! fields and every function, by name, order and type. No C# compiler is needed.

use std::collections::BTreeMap;

/// The text without its comments and preprocessor lines, its white space single spaces.
fn plain(text: &str) -> String {
    let mut out = String::new();
    let mut rest = text;
    while let Some(at) = rest.find("/*") {
        out.push_str(&rest[..at]);
        rest = &rest[at + rest[at..].find("*/").expect("a comment ends") + 2..];
    }
    out.push_str(rest);
    let lines = out.lines().map(|l| l.split("//").next().unwrap_or_default()).filter(|l| !l.trim_start().starts_with('#'));
    lines.flat_map(str::split_whitespace).collect::<Vec<_>>().join(" ")
}

/// What stands between `open` and the next `close` after it, for each `open`, with what is before it up to `from`.
fn blocks<'a>(text: &'a str, open: &str) -> Vec<(&'a str, &'a str)> {
    text.match_indices(open)
        .map(|(at, _)| {
            let body = at + text[at..].find('{').expect("a block opens") + 1;
            (text[at + open.len()..body - 1].trim(), &text[body..body + text[body..].find('}').expect("a block closes")])
        })
        .collect()
}

/// A type of the header as C# names it.
fn in_c_sharp(c: &str) -> String {
    let c = c.replace("const ", "").replace(" const", "").replace(' ', "");
    let (name, stars) = c.split_at(c.find('*').unwrap_or(c.len()));
    let name = match name {
        "char" | "uint8_t" => "byte",
        "int32_t" | "CharamoveStatus" => "int",
        "uint32_t" => "uint",
        "uint64_t" => "ulong",
        "size_t" => "UIntPtr",
        // A figure is a handle there.
        "CharamoveFigure" => return format!("IntPtr{}", &stars[1..]),
        other => other.strip_prefix("Charamove").unwrap_or(other),
    };
    format!("{name}{stars}")
}

/// `type name` apart; a star before the name is the type's.
fn split(declaration: &str) -> (String, String) {
    let at = declaration.rfind([' ', '*']).expect("a type and a name") + 1;
    (declaration[..at].trim().to_owned(), declaration[at..].to_owned())
}

/// A header's field as C#'s: (type, name, how many of them in place, 0 for one that is no array).
fn c_fields(body: &str) -> Vec<(String, String, usize)> {
    let mut fields = Vec::new();
    for field in body.split(';').map(str::trim).filter(|f| !f.is_empty()) {
        let (declared, count) = match field.split_once('[') {
            None => (field, 0),
            Some((declared, sizes)) => (declared, sizes.split('[').map(|n| n.trim_end_matches(']').parse::<usize>().expect("a size")).product()),
        };
        let (kind, name) = split(declared);
        let kind = in_c_sharp(&kind);
        if (kind.as_str(), count) == ("CryingEye", 2) {
            // C# has no array of structs in place.
            fields.push((kind.clone(), format!("{name}_left"), 0));
            fields.push((kind, format!("{name}_right"), 0));
        } else {
            fields.push((kind, name, count));
        }
    }
    fields
}

fn unity_fields(body: &str) -> Vec<(String, String, usize)> {
    let fields = body.split(';').map(str::trim).filter(|f| !f.is_empty());
    fields
        .map(|field| {
            let field = field.strip_prefix("public ").expect("a public field");
            match field.strip_prefix("fixed ") {
                None => {
                    let (kind, name) = split(field);
                    (kind, name, 0)
                }
                Some(field) => {
                    let (declared, count) = field.trim_end_matches(']').split_once('[').expect("a fixed buffer's size");
                    let (kind, name) = split(declared);
                    (kind, name, count.parse().expect("a size"))
                }
            }
        })
        .collect()
}

#[test]
fn unity_declares_what_the_header_does() {
    let header = plain(include_str!("../include/charamove_player.h"));
    let unity = plain(include_str!("../../unity/Runtime/Native.cs"));

    // The structs.
    let c: BTreeMap<_, _> = blocks(&header, "typedef struct Charamove").into_iter().filter(|(name, _)| !name.contains(';')).map(|(name, body)| (name.to_owned(), c_fields(body))).collect();
    let cs: BTreeMap<_, _> = blocks(&unity, "internal struct ").into_iter().map(|(name, body)| (name.to_owned(), unity_fields(body))).collect();
    assert_eq!(c, cs);
    assert_eq!(c.len(), 11, "{:?}", c.keys());
    assert_eq!(unity.matches("[StructLayout(LayoutKind.Sequential)] internal struct ").count(), c.len());

    // The numbers: CHARAMOVE_MASK_LEFT_EYE is MaskLeftEye.
    let mut numbers: BTreeMap<String, String> = blocks(&header, "enum")
        .into_iter()
        .flat_map(|(_, body)| body.split(','))
        .map(|line| {
            let (name, value) = line.split_once('=').expect("each number is given");
            let words = name.trim().strip_prefix("CHARAMOVE_").expect("the prefix").split('_');
            (words.map(|w| w[..1].to_owned() + &w[1..].to_lowercase()).collect(), value.trim().to_owned())
        })
        .collect();
    let version = include_str!("../include/charamove_player.h").lines().find_map(|l| l.strip_prefix("#define CHARAMOVE_ABI_VERSION ")).expect("the version");
    numbers.insert("AbiVersion".into(), version.trim_end_matches('u').to_owned());
    let declared: BTreeMap<String, String> = unity
        .split(';')
        .filter_map(|line| line.trim().rsplit_once("internal const "))
        .map(|(_, line)| {
            let (name, value) = line.split_once(" = ").expect("a constant's value");
            (name.split(' ').nth(1).expect("its name").to_owned(), value.to_owned())
        })
        .collect();
    assert_eq!(numbers, declared);

    // The functions.
    let list = |arguments: &str| arguments.split(',').map(|a| a.trim().to_owned()).filter(|a| !a.is_empty() && a != "void").collect::<Vec<_>>();
    let function = |line: &str| {
        let (before, arguments) = line.split_once('(').expect("its arguments");
        let (kind, name) = split(before);
        (name, kind, list(arguments.trim_end_matches(')')))
    };
    let mut c: Vec<_> = header.split(';').filter_map(|line| line.rsplit_once("CHARAMOVE_API ")).map(|(_, line)| function(line)).collect();
    for (_, kind, arguments) in &mut c {
        *kind = in_c_sharp(kind);
        for argument in arguments {
            let (kind, name) = split(argument);
            *argument = format!("{} {name}", in_c_sharp(&kind));
        }
    }
    let cs: Vec<_> = unity.split(';').filter_map(|line| line.split_once("[DllImport(Library, CallingConvention = C)] internal static extern ")).map(|(_, line)| function(line)).collect();
    assert_eq!(c, cs);
    assert_eq!(c.len(), 24);
}

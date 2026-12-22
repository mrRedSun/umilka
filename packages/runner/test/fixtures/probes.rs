//! One program with every behaviour the executor has to handle, chosen by its first argument.
//! Compiled with profile rust-wasip1-v1 and committed as probes.wasm, so the runner's tests need
//! no compiler. `pnpm fixtures` rebuilds it, and `pnpm check:sandbox` fails when it is stale.

use std::hint::black_box;
use std::io::{Read, Write};

static MARK: [u8; 8] = *b"intact!!";
static mut STARTS: u32 = 0;

fn spin() -> ! {
    let mut i: u64 = 0;
    loop {
        i = black_box(i.wrapping_add(1));
    }
}

/// Small frames: most of the state lives in wasm locals, so the engine's own stack runs out first.
fn recurse_small(n: u64) -> u64 {
    black_box(recurse_small(black_box(n + 1))) + 1
}

/// 16 KiB frames: the 1 MiB stack in linear memory runs out first. MARK sits next to it.
fn recurse_big(n: u64) -> u64 {
    let mut frame = [0u8; 16 * 1024];
    frame[(n as usize) % frame.len()] = n as u8;
    black_box(&mut frame);
    if n % 16 == 0 {
        eprintln!("{}", std::str::from_utf8(black_box(&MARK)).unwrap());
    }
    recurse_big(n + 1) + frame[0] as u64
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let mode = args.first().map(String::as_str).unwrap_or("hello");
    match mode {
        "hello" => println!("hello 🌍"),
        "args" => println!("{}", args[1..].join("|")),
        "env" => println!("{}", std::env::vars().count()),
        "stdin" => {
            let mut text = String::new();
            std::io::stdin().read_to_string(&mut text).unwrap();
            print!("{text}");
        }
        "files" => println!("{}", std::fs::read_to_string("/etc/passwd").is_err()),
        // SAFETY: there is one thread.
        "static" => unsafe {
            STARTS += 1;
            println!("{}", *(&raw const STARTS));
        },
        "exit" => {
            eprintln!("leaving");
            std::process::exit(7)
        }
        "panic" => panic!("on purpose"),
        "abort" => std::process::abort(),
        // Bytes of one character, written one at a time.
        "split" => {
            let mut out = std::io::stderr();
            for byte in "é🌍".bytes() {
                out.write_all(&[byte]).unwrap();
            }
        }
        "bom" => print!("\u{feff}x"),
        "spin" => spin(),
        "two-lines-then-spin" => {
            println!("one");
            println!("two");
            spin()
        }
        // More writes than the burst, then a pause that earns credit back, then two more lines.
        "burst-pause-then-spin" => {
            for i in 0..200 {
                println!("line {i}");
            }
            std::thread::sleep(std::time::Duration::from_millis(300));
            println!("after");
            println!("the pause");
            spin()
        }
        "flood" => loop {
            println!("the quick brown fox jumps over the lazy dog");
        },
        // One-byte writes: the worst case for the number of messages.
        "flood-bytes" => loop {
            eprint!("x");
        },
        "exactly" => {
            let count: usize = args[1].parse().unwrap();
            print!("{}", "x".repeat(count));
        }
        "wide" => {
            // Three-byte characters, so a cap that is no multiple of three cuts one in half.
            print!("{}", "∞".repeat(100_000));
        }
        "recurse-small" => println!("{}", recurse_small(0)),
        "recurse-big" => println!("{}", recurse_big(0)),
        "allocate" => println!("{}", vec![1u8; black_box(100 << 20)].len()),
        "grow" => {
            let mut keep = Vec::new();
            for i in 1u64.. {
                keep.push(vec![i as u8; 1 << 20]);
                println!("{i}");
            }
        }
        other => panic!("no mode {other}"),
    }
}

//! jail-probe <what> [args...]
//!
//! Runs in the compiler's place to show what the jail allows, because Rust source can neither make
//! system calls nor look around while it compiles. The jail's self test uses `idle` and `syscall` at
//! every start; the escape suite uses the rest. Answers go to standard error, like diagnostics.
//!
//!   idle [name]              waits to be looked at from outside, or killed
//!   syscall <number> [a b c] makes one system call and says what came back
//!   look                     process ids, CPUs, environment, and every file outside the toolchain
//!   write <path> <bytes>     writes one file
//!   fill <directory> <bytes> writes files of 1 MiB until one fails
//!   eat <bytes>              allocates and touches memory
//!   threads <count>          starts threads that stay

use std::fs;
use std::io::Write;

unsafe extern "C" {
    fn syscall(number: i64, ...) -> i64;
}

fn list(directory: &str) {
    let Ok(entries) = fs::read_dir(directory) else {
        eprintln!("unreadable {directory}");
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path().display().to_string();
        eprintln!("file {path}");
        if path != "/opt/rust" && entry.file_type().is_ok_and(|kind| kind.is_dir()) {
            list(&path);
        }
    }
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let number = |at: usize| args.get(at).and_then(|v| v.parse::<i64>().ok()).unwrap_or(0);
    let text = |at: usize| args.get(at).map_or("", String::as_str);
    match text(0) {
        "idle" => loop {
            std::thread::park();
        },
        "syscall" => {
            // SAFETY: a test binary inside the jail; a call that breaks this process breaks nothing else.
            let result = unsafe { syscall(number(1), number(2), number(3), number(4)) };
            eprintln!("returned {result} {}", std::io::Error::last_os_error());
        }
        "look" => {
            eprintln!("pid {}", std::process::id());
            eprintln!("cpus {}", std::thread::available_parallelism().map_or(0, |n| n.get()));
            for (name, value) in std::env::vars() {
                eprintln!("env {name}={value}");
            }
            list("/");
            for directory in ["", "/opt", "/opt/rust", "/lib64", "/dev", "/job/src", "/job"] {
                let written = fs::write(format!("{directory}/x"), "x");
                eprintln!("write {directory}/x {}", written.map_or_else(|e| e.to_string(), |()| "worked".into()));
            }
        }
        "write" => {
            let mut file = fs::File::create(text(1)).expect("create");
            let block = vec![1u8; 1 << 20];
            for _ in 0..(number(2) >> 20) {
                file.write_all(&block).expect("write");
            }
            eprintln!("wrote {}", number(2));
        }
        "fill" => {
            let block = vec![1u8; 1 << 20];
            for index in 0..(number(2) >> 20) {
                if let Err(cause) = fs::write(format!("{}/{index}", text(1)), &block) {
                    eprintln!("stopped after {index} MiB: {cause}");
                    return;
                }
            }
            eprintln!("wrote {}", number(2));
        }
        "eat" => {
            let memory = vec![1u8; number(1) as usize];
            eprintln!("touched {}", memory.iter().step_by(4096).map(|&byte| byte as usize).sum::<usize>() * 4096);
        }
        "threads" => {
            let hold = || std::thread::park();
            let started = (0..number(1)).take_while(|_| std::thread::Builder::new().spawn(hold).is_ok()).count();
            eprintln!("started {started}");
        }
        other => eprintln!("jail-probe: unknown: {other}"),
    }
}

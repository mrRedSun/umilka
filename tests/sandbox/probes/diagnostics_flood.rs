// 2^15 type errors.
macro_rules! e { () => { let _: () = 1u8; }; }
macro_rules! d2 { () => { e!(); e!(); }; }
macro_rules! d4 { () => { d2!(); d2!(); }; }
macro_rules! d8 { () => { d4!(); d4!(); }; }
macro_rules! d16 { () => { d8!(); d8!(); }; }
macro_rules! d32 { () => { d16!(); d16!(); }; }
macro_rules! d64 { () => { d32!(); d32!(); }; }
macro_rules! d128 { () => { d64!(); d64!(); }; }
macro_rules! d256 { () => { d128!(); d128!(); }; }
macro_rules! d512 { () => { d256!(); d256!(); }; }
macro_rules! d1k { () => { d512!(); d512!(); }; }
macro_rules! d2k { () => { d1k!(); d1k!(); }; }
macro_rules! d4k { () => { d2k!(); d2k!(); }; }
macro_rules! d8k { () => { d4k!(); d4k!(); }; }
macro_rules! d16k { () => { d8k!(); d8k!(); }; }
macro_rules! d32k { () => { d16k!(); d16k!(); }; }
fn main() { d32k!(); }

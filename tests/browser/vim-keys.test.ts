/**
 * Vim's editing commands with real key presses in Chromium: before, keys, after. What a command
 * should do comes from Neovim's documentation; where the engine differs, docs/DESIGN.md says so and
 * no row claims otherwise.
 */
import { describe, expect, it } from "vitest"
import { mark, useEditor } from "../support/vim-editor.ts"

const { open, keys, looks, shown, mode } = useEditor()

type Row = readonly [keys: string, before: string, after: string]
const table = (name: string, rows: ReadonlyArray<Row>) =>
  describe(name, () => {
    it.each(rows)("%s on %j", async (typed, before, after) => {
      await open(before)
      await keys(typed)
      // Without the mark a row is about the text only.
      expect(after.includes(mark) ? await shown() : (await looks()).text).toBe(after)
      expect(await mode()).toBe("-- NORMAL --")
    })
  })

// The rows of the table in docs/DESIGN.md that are about text alone, with their numbers.
table("the design's table", [
  /*  1 */ ["dw", "fn ¦main() {}", "fn ¦() {}"],
  /*  2 */ ["Y$p", "¦let x = 1;", "let x = 1;let x = 1¦;"],
  /*  3 */ ["ci(x<Esc>", "foo(¦bar, baz)", "foo(¦x)"],
  /*  4 */ ["cwONE<Esc>w.", "¦one two", "ONE ON¦E"],
  /*  5 */ ["3dd", "¦1\n2\n3\n4\n5", "¦4\n5"],
  /*  6 */ ["qaA!<Esc>jq2@a", "¦a\nb\nc", "a!\nb!\nc¦!"],
  /*  7 */ ["<C-v>jjIx<Esc>", "¦ab\ncd\nef", "¦xab\nxcd\nxef"],
  /*  8 */ [":2,3s/a/b/<CR>", "¦a\na\na", "a\nb\n¦b"],
  /*  9 */ [":%s/x/y/g<CR>", "¦x x\nx", "y y\n¦y"],
  /* 10 */ ["maG'a", "¦1\n2\n3\n4\n5", "¦1\n2\n3\n4\n5"],
  /* 11 */ [`"ayyj"byy"ap"bp`, "¦one\ntwo", "one\ntwo\none\n¦two"],
  /* 12 */ ["/one<CR>", "¦one two one", "one two ¦one"],
  /* 13 */ ["ihello<Esc>u", "¦", "¦"],
  /* 13 */ ["ihello<Esc>u<C-r>", "¦", "¦hello"],
])

table("motions", [
  ["wx", "¦foo.bar baz", "foo¦bar baz"],
  ["Wx", "¦foo.bar baz", "foo.bar ¦az"],
  ["ex", "¦foo bar", "fo¦ bar"],
  ["$bx", "¦foo bar", "foo ¦ar"],
  ["$gex", "¦foo bar", "fo¦ bar"],
  ["fbx", "¦foo bar baz", "foo ¦ar baz"],
  ["2fbx", "¦foo bar baz", "foo bar ¦az"],
  ["tbx", "¦foo bar", "foo¦bar"],
  ["fb;x", "¦foo bar baz", "foo bar ¦az"],
  ["fb;,x", "¦foo bar baz", "foo ¦ar baz"],
  ["$Fox", "¦foo bar", "fo¦ bar"],
  ["$x^x0x", "¦  foo", "¦ o"],
  ["%x", "¦f(a(b)c)d", "f(a(b)c¦d"],
  ["Gx", "¦a1\nb2\nc3", "a1\nb2\n¦3"],
  ["2Gx", "¦a1\nb2\nc3", "a1\n¦2\nc3"],
  [":2<CR>x", "¦a1\nb2\nc3", "a1\n¦2\nc3"],
  ["Gggx", "¦a1\nb2", "¦1\nb2"],
  ["}x", "¦ab\n\ncd", "ab\n¦\ncd"],
  ["}dd", "¦ab\n\ncd", "ab\n¦cd"],
  ["<CR>x", "a¦b\n  cd", "ab\n  ¦d"],
  ["-x", "ab\nc¦d", "¦b\ncd"],
  // The column is remembered over a short line, and `$` sticks to the end.
  ["jjx", "ab¦cd\nx\nefgh", "abcd\nx\nef¦h"],
  ["$jjx", "¦ab\nx\nefgh", "ab\nx\nef¦g"],
  // No motion past the first and the last line, and so no operation either.
  ["j", "a\n¦bc", "a\n¦bc"],
  ["k", "a¦b\nc", "a¦b\nc"],
  ["dj", "a\n¦b", "a\n¦b"],
  ["9jx", "¦a1\nb2\nc3", "a1\nb2\n¦3"],
  ["<S-Right>x", "¦foo bar", "foo ¦ar"],
  ["<C-End>x", "¦a1\nb2", "a1\n¦2"],
  ["G<C-o>x", "a¦1\nb\nc", "¦a\nb\nc"],
  ["G<C-o><C-i>x", "a¦1\nb\nc3", "a1\nb\n¦3"],
  ["G<C-o><Tab>x", "a¦1\nb\nc3", "a1\nb\n¦3"],
  ["G``x", "a¦1\nb\nc", "¦a\nb\nc"],
])

table("operators", [
  ["d$", "one ¦two three", "one¦ "],
  ["D", "one ¦two three", "one¦ "],
  ["d2w", "¦one two three", "¦three"],
  ["2dw", "¦one two three", "¦three"],
  ["dtx", "¦abxc", "¦xc"],
  ["dfx", "¦abxc", "¦c"],
  ["d%", "a¦(b(c))d", "a¦d"],
  ["dG", "a\n¦b\nc", "¦a"],
  ["dk", "a\nb\n¦c", "¦a"],
  ["ddp", "¦a\nb", "b\n¦a"],
  ["xp", "¦ab", "b¦a"],
  ["yyP", "¦a\nb", "¦a\na\nb"],
  ["yiwP", "¦ab c", "a¦bab c"],
  ["ccx<Esc>", "    ¦foo\nbar", "    ¦x\nbar"],
  ["Cx<Esc>", "one ¦two", "one ¦x"],
  ["sx<Esc>", "¦abc", "¦xbc"],
  ["Sx<Esc>", "ab¦c", "¦x"],
  ["J", "¦a\n  b", "a¦ b"],
  ["gJ", "¦a\n  b", "a¦  b"],
  ["3J", "¦a\nb\nc", "a b¦ c"],
  ["~~", "¦abc", "AB¦c"],
  ["g~iw", "¦aBc d", "¦AbC d"],
  ["gUiw", "a¦bc d", "¦ABC d"],
  ["guu", "¦ABC", "¦abc"],
  [">>", "¦a\nb", "    ¦a\nb"],
  ["2>>", "¦a\nb\nc", "    ¦a\n    b\nc"],
  ["<lt><lt>", "        ¦a", "    ¦a"],
  ["=G", "¦fn a() {\nb();\n}", "¦fn a() {\n    b();\n}"],
  ["gcc", "¦let x;", "¦// let x;"],
  ["gccgcc", "¦let x;", "¦let x;"],
  ["rx", "¦abc", "¦xbc"],
  ["3rx", "¦abcd", "xx¦xd"],
  ["Rxy<Esc>", "¦abcd", "x¦ycd"],
  ["<C-a>", "¦x = 9;", "x = 1¦0;"],
  ["5<C-x>", "x = ¦9;", "x = ¦4;"],
  [`yy"_ddp`, "¦a\nb", "b\n¦a"],
])

table("text objects", [
  ["diw", "foo b¦ar baz", "foo ¦ baz"],
  ["daw", "foo b¦ar baz", "foo ¦baz"],
  ["diW", "foo b¦a.r baz", "foo ¦ baz"],
  [`ci"x<Esc>`, `say("¦hi there")`, `say("¦x")`],
  // The first quoted text after the cursor, as in Vim.
  [`ci"x<Esc>`, `¦say("hi")`, `say("¦x")`],
  [`da"`, `a "¦b" c`, "a ¦c"],
  ["di{", "fn a() { ¦b }", "fn a() {¦}"],
  ["daB", "fn a() { ¦b }", "fn a()¦ "],
  ["dib", "a(b, (¦c))", "a(b, (¦))"],
  ["da[", "a[¦b]c", "a¦c"],
  ["di<lt>", "Vec<¦u8>", "Vec<¦>"],
  [`va"d`, `a "¦b" c`, "a ¦c"],
  [`da"`, `a "¦b"`, "¦a"],
  ["dap", "¦a\nb\n\nc", "¦c"],
  ["dip", "¦a\nb\n\nc", "¦\nc"],
  ["yi(P", "f(¦ab)", "f(a¦bab)"],
])

table("repeating", [
  ["x..", "¦abcd", "¦d"],
  ["dd.", "¦a\nb\nc", "¦c"],
  ["2x.", "¦abcdef", "¦ef"],
  ["A;<Esc>j.", "¦a\nb", "a;\nb¦;"],
  ["ox<Esc>.", "¦a", "a\nx\n¦x"],
  ["3ix<Esc>", "¦a", "xx¦xa"],
  ["3ox<Esc>", "¦a", "a\nx\nx\n¦x"],
  ["ciwx<Esc>w.", "¦foo bar", "x ¦x"],
  ["i(a)<Esc>.", "¦", "(a(a¦))"],
  ["Aa(b)c<Esc>j.", "¦x\ny", "xa(b)c\nya(b)¦c"],
  ["qaf,s;<Esc>q@a", "¦a,b,c", "a;b¦;c"],
  ["qaf,s;<Esc>q@a@@", "¦a,b,c,d", "a;b;c¦;d"],
  ["qa0i(x)<Esc>jq@a", "¦a\nb\nc", "(x)a\n(x)b\n¦c"],
  ["qaddq2@a", "¦a\nb\nc\nd", "¦d"],
])

table("registers", [
  [`"ayw$"ap`, "¦foo bar", "foo barfoo¦ "],
  [`"ayyj"Ayyj"ap`, "¦a\nb\nc", "a\nb\nc\n¦a\nb"],
  [`yiwwdiw"0P`, "¦foo bar", "foofo¦o "],
  [`dddd"2P`, "¦a\nb\nc", "¦a\nc"],
  [`dd"1pp`, "¦a\nb", "b\na\n¦a"],
  ["yiwo<C-r>0!<Esc>", "¦foo", "foo\nfoo¦!"],
  ["yiwwviwp", "¦foo bar", "foo fo¦o"],
  ["yy:$<CR>p", "¦a\nb", "a\nb\n¦a"],
])

table("visual mode", [
  ["veld", "¦foo bar", "¦bar"],
  ["vbd", "foo ba¦r", "foo¦ "],
  ["Vjd", "¦a\nb\nc", "¦c"],
  ["viwcx<Esc>", "foo ¦bar", "foo ¦x"],
  ["vi(d", "f(a, ¦b)", "f(¦)"],
  ["vlloy", "¦abcd", "¦abcd"],
  ["vjox", "a¦b\nc", "¦a"],
  ["Vj>", "¦a\nb\nc", "    ¦a\n    b\nc"],
  ["vlU", "¦abc", "¦ABc"],
  ["vl~", "¦abc", "¦ABc"],
  ["vlrx", "¦abc", "¦xxc"],
  ["VjJ", "¦a\nb", "a¦ b"],
  ["ViwY$p", "¦a", "a\n¦a"],
  ["vl<Esc>$gvd", "¦abc", "¦c"],
  ["<C-v>jd", "a¦b\ncd", "¦a\nc"],
  ["<C-v>jlcx<Esc>", "¦abc\ndef", "¦xc\nxf"],
  ["<C-v>j$Ax<Esc>", "¦a\nbc", "a¦x\nbcx"],
  ["<C-v>jAx<Esc>", "¦ab\ncd", "a¦xb\ncxd"],
  ["<C-v>jrx", "¦ab\ncd", "¦xb\nxd"],
  ["<C-v>jyP", "¦ab\ncd", "¦aab\nccd"],
  ["<C-v>jjI// <Esc>u", "¦a\nb\nc", "¦a\nb\nc"],
])

table("search and substitute", [
  ["/b<CR>nx", "¦a b b", "a b¦ "],
  ["/b<CR>nNx", "¦a b b", "a ¦ b"],
  ["?a<CR>x", "a b ¦c", "¦ b c"],
  ["*x", "¦ab cd ab", "ab cd ¦b"],
  ["#x", "ab cd ¦ab", "¦b cd ab"],
  ["d/c<CR>", "a¦bbc", "a¦c"],
  ["/a<CR>cgnx<Esc>.", "¦- a a", "- x ¦x"],
  // Vim's patterns, not JavaScript's.
  ["/a(<CR>x", "¦- a(", "- ¦("],
  [String.raw`:%s/\(\w\)=\(\w\)/\2=\1/<CR>`, "¦a=b\nc=d", "b=a\n¦d=c"],
  [String.raw`:%s/\<a\>/x/g<CR>`, "¦a ab a", "x ab ¦x"],
  [String.raw`:s/a\+/x/<CR>`, "¦aab", "¦xb"],
  [String.raw`:s/\v(a)(b)/\2\1/<CR>`, "¦ab", "¦ba"],
  [":s/b/[&]/<CR>", "¦abc", "a¦[b]c"],
  [":s#/#.#g<CR>", "¦a/b/c", "a.b¦.c"],
  [String.raw`:%s#b#\&&#g<CR>`, "¦ab\nb", "a&b\n&b"],
  [":s/a/b/|<BS><CR>", "¦a", "¦b"],
  ["Vj:s/a/b/<CR>", "¦a\na\na", "b\n¦b\na"],
  [":%s/a/x/gc<CR>nyq", "¦a a a", "a x a"],
  [":g/a/d<CR>", "¦a\nb\na\nc", "b\nc"],
  [":v/a/d<CR>", "¦a\nb\na", "a\na"],
  [":%norm A;<CR>", "¦a\nb", "a;\nb¦;"],
  [":2,3d<CR>", "¦a\nb\nc\nd", "a\nd"],
  [":%sort<CR>", "¦c\na\nb", "¦a\nb\nc"],
])

// Most files end in a newline, which is not a line to Vim.
table("a file that ends in a newline", [
  ["Gx", "¦ab\ncd\n", "ab\n¦d\n"],
  ["Gox<Esc>", "¦a\n", "a\n¦x\n"],
  ["Gdd", "¦a\nb\n", "¦a\n"],
  ["jdG", "¦a\nb\nc\n", "¦a\n"],
  ["ggdG", "a\n¦b\n", "¦"],
  ["jjjjx", "¦ab\ncd\n", "ab\n¦d\n"],
  ["yyGp", "¦a\nb\n", "a\nb\n¦a\n"],
  ["ddGp", "¦a\nb\n", "b\n¦a\n"],
  [":%sort<CR>", "¦b\na\n", "a\nb\n"],
  [":%norm A;<CR>", "¦a\nb\n", "a;\nb¦;\n"],
  [":$d<CR>", "¦a\nb\n", "a\n"],
  ["Vjj>", "¦a\nb\n", "    ¦a\n    b\n"],
])

table("insert mode", [
  ["Ifoo<Esc>", "  a¦b", "  fo¦oab"],
  ["gIx<Esc>", "  a¦b", "¦x  ab"],
  ["Ox<Esc>", "¦a", "¦x\na"],
  ["of(<Esc>", "fn a() {\n    ¦b;\n}", "fn a() {\n    b;\n    f¦()\n}"],
  ["ix<Esc>ggiy<Esc>Ggiz<Esc>", "¦\na", "y¦zx\na"],
  ["ia b<C-h>c<Esc>", "¦", "a ¦c"],
  ["ia b<C-u>c<Esc>", "¦", "¦c"],
  ["ia<C-o>0b<Esc>", "¦", "¦ba"],
  ["ix<C-[>", "¦", "¦x"],
  ["ix<C-c>", "¦", "¦x"],
  ["ifoo<Esc>o<C-a><Esc>", "¦", "foo\nfo¦o"],
  ["oa;<CR>b<Esc>", "fn a() {¦\n}", "fn a() {\n    a;\n    ¦b\n}"],
  ["ia<Tab>b<Tab><Tab>c<Esc>", "¦", "a   b       ¦c"],
])

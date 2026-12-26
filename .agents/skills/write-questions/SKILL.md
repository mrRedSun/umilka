---
name: write-questions
description: How to write questions that test understanding instead of memory. Load it before writing, changing or reviewing a quiz question, or a question put to the learner in an explainer or in exercise instructions.
---

# Write questions

A question earns its place when it passes all three tests:

1. **Use.** The answer changes what the learner writes, chooses, or understands from an error. A
   fact they would look up when they need it (a width, a limit, a size in bytes, the input where a
   number overflows) belongs in the explainer.
2. **Reasoning.** A learner who understood the idea can work the answer out from what the question
   shows. The question states each fact it depends on, so somebody who only memorised the page has
   no advantage.
3. **Subject.** It is about the technology the course teaches, never about umilka: its limits, its
   buttons, where programs run. Such facts teach nothing that the learner can use elsewhere, so an
   explainer may state them, and no prompt, option, feedback or explanation needs them. "Press **Run**"
   as wording is fine.

This holds for every question a learner reads: in a quiz, an explainer or exercise instructions.
The file format is in [COURSE-FORMAT.md](../../../docs/COURSE-FORMAT.md#quiz-kind-quiz).

## Steps

1. **Name the decision.** Complete this sentence: "The learner has to decide ... when they ...".
   Done when it names code they write, a choice they make or an error they read, and the course has
   taught everything it needs by this step.
2. **Pick the type that fits the idea.**

   | The idea | Type |
   | --- | --- |
   | what a program does: a value, a scope, an order | `predict-output` |
   | a rule the compiler enforces | `does-it-compile`, sometimes with a program that looks wrong and compiles |
   | one best choice: a fix, a type, a design | `single-choice` |
   | several statements or lines, each right or wrong by itself | `multiple-choice` |

3. **Write the prompt.** Show the situation, the code or the error message, and the facts. Done when
   the answer follows from the prompt and the idea, with the lesson closed.
4. **Take each wrong option from a real misunderstanding.** Its feedback speaks to that
   misunderstanding and leaves the right answer for the learner to find. Done when you can name the
   wrong belief behind every wrong option.
5. **Prove the claims.** Compile and run what the prompt, options, feedback and explanation say about
   behaviour, the wrong options included. `content verify` proves only the answers of questions with
   `code` and the runnable code blocks. Done when every such claim has a run behind it.
6. **Check each question before you commit it.** Done when all of these hold:
   - You can say what the learner does differently because they know the answer.
   - With every number and name from the lesson forgotten, the prompt still gives enough to answer.
   - The answer is not in the prompt, in an earlier question, or visible from the length of an option.
   - The right answer's position varies within the quiz.
   - A question whose answer changed has a new question id, in a step that keeps its id.

## Examples

Bad: "Programs here cannot read the keyboard, files or the network. Which of these programs shows all
of its output when you press **Run**?" It asks how umilka runs programs. The answer says nothing about
Rust.

Bad: "What is the smallest `n` for which `fib(n)` overflows a `u32`?" Nobody writes different code for
knowing that it is 48, and understanding overflow does not produce the number.

Good: "`fn fib(n: u16) -> u16` is right for 20 and panics for 28 with 'attempt to add with overflow'.
Which change makes `fib(28)` right?" The learner will meet that message and has to choose a fix. The
wrong options are beliefs people hold: `wrapping_add` repairs the sum, the recursion is too deep, the
argument is too large.

`VerbosityFilter` is a logger built from another logger: it decides whether a message goes on, and
leaves the logging itself to `inner`. Its `log` can call `self.inner.log` because `inner` is a
`MemoryLogger`, which implements `Logger`.

The filter works only with a `MemoryLogger` inside. The next lessons, on generics, make it work
with any type that implements `Logger`.

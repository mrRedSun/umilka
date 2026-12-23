In `normalize`, `*item /= mag` changes each element. That works because the loop goes over an
exclusive reference to the array, so it gives an exclusive reference to each element.

The functions could also take slices, such as `fn magnitude(vector: &[f64]) -> f64`. That works
for vectors of any length, at the cost of a length check at run time.

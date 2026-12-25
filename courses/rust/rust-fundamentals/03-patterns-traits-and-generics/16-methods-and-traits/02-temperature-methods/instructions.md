Add two methods to `Temperature`, in an `impl` block:

- `fahrenheit`, which returns the temperature in degrees Fahrenheit: the Celsius value times 9,
  divided by 5, plus 32,
- `is_freezing`, which returns whether the Celsius value is 0 or below.

Neither changes the temperature, so they take `&self`. The program should then print:

```text
77°F, freezing: false
```

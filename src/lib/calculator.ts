export function calculate(expression: string): number {
  if (expression.length > 500) throw new Error("Use at most 500 characters.");

  const tokenPattern = /\s+|(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?|[+*/%^()-]/iy;
  const tokens: string[] = [];
  while (tokenPattern.lastIndex < expression.length) {
    const position = tokenPattern.lastIndex;
    const match = tokenPattern.exec(expression);
    if (!match)
      throw new Error(`Unexpected character at position ${position + 1}.`);
    if (match[0].trim()) tokens.push(match[0]);
  }
  let cursor = 0;
  const peek = () => tokens[cursor];

  function finite(value: number) {
    if (!Number.isFinite(value))
      throw new Error("The calculation must yield a finite number.");
    return value;
  }

  function sum(): number {
    let value = product();
    while (peek() === "+" || peek() === "-") {
      const operator = tokens[cursor++];
      const right = product();
      value = finite(operator === "+" ? value + right : value - right);
    }
    return value;
  }

  function product(): number {
    let value = signed();
    while (peek() === "*" || peek() === "/" || peek() === "%") {
      const operator = tokens[cursor++];
      const right = signed();
      if (operator !== "*" && right === 0) {
        throw new Error("Division or remainder by zero is undefined.");
      }
      if (operator === "*") value = finite(value * right);
      else if (operator === "/") value = finite(value / right);
      else value = finite(value % right);
    }
    return value;
  }

  function signed(): number {
    if (peek() === "-") {
      cursor++;
      return -signed();
    }
    if (peek() === "+") {
      cursor++;
      return signed();
    }
    return power();
  }

  function power(): number {
    const base = primary();
    if (peek() !== "^") return base;
    cursor++;
    return finite(base ** signed());
  }

  function primary(): number {
    if (peek() === "(") {
      cursor++;
      const value = sum();
      if (tokens[cursor++] !== ")")
        throw new Error("Expected a closing parenthesis.");
      return value;
    }
    const token = tokens[cursor++];
    if (!token || !/^[\d.]/.test(token))
      throw new Error("Expected a number or parenthesized expression.");
    return finite(Number(token));
  }

  const result = sum();
  if (cursor !== tokens.length)
    throw new Error(`Unexpected token "${peek()}".`);
  return result;
}

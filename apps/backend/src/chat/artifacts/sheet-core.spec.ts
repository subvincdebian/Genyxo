import {
  parseBook,
  renameInFormula,
  resizeFormula,
  SheetCalc,
  SheetFault,
  shiftFormula,
  showCell,
  writeBook,
} from "@genyxo/contracts";

const now = new Date(2026, 11, 26, 12);
function result(formula: string, rows = "") {
  const book = parseBook(`${rows}\n## Calc\n${formula}`);
  const { value } = new SheetCalc(book, now).cell(book.length - 1, 0, 0);
  return value instanceof SheetFault ? value.code : value;
}
const goods = `## Товари
Назва,К-сть,Ціна,Дата
Яблука,3,10.5,2026-01-15
Груші,5,8,2026-02-20
"Сік, 1 л",2,42,2026-02-28`;

describe("sheet files", () => {
  it("reads and writes the same text", () => {
    const source = `## Бюджет
%% width A=160 C=90
%% freeze 1
%% style A1:C1 bold fill=green
%% style C2:C3 format=uah:2
Стаття,К-сть,Сума
"Оренда, офіс",1,=SUM(B2,3)*2
"=IF(A1=""x"",1,2)",'007,"a ""b"""

Разом

## Second
,
x`;
    const book = parseBook(source);
    expect(book.map((sheet) => sheet.name)).toEqual(["Бюджет", "Second"]);
    expect(book[0].rows).toEqual([
      ["Стаття", "К-сть", "Сума"],
      ["Оренда, офіс", "1", "=SUM(B2,3)*2"],
      ['=IF(A1="x",1,2)', "'007", 'a "b"'],
      [],
      ["Разом"],
    ]);
    expect(book[0].styles.get("C3")).toEqual({ format: "uah", digits: 2 });
    expect(book[1].rows).toEqual([[], ["x"]]);
    const written = writeBook(book);
    expect(written).toBe(
      source.replace('"=IF(A1=""x"",1,2)"', '=IF(A1="x",1,2)'),
    );
    expect(writeBook(parseBook(written))).toBe(written);
  });

  it("accepts what a model tends to write", () => {
    expect(parseBook("```csv\nІмя;Бал\nОля;=SUM(1;2)\n```")[0].rows).toEqual([
      ["Імя", "Бал"],
      ["Оля", "=SUM(1;2)"],
    ]);
    expect(parseBook("a\tb\n1,5\t2")[0].rows[1]).toEqual(["1,5", "2"]);
    expect(parseBook('x,"line 1\nline 2",y')[0].rows).toEqual([
      ["x", "line 1\nline 2", "y"],
    ]);
    expect(parseBook("")).toHaveLength(1);
    expect(parseBook("## A\n1\n## A\n2")[1].name).toBe("A 2");
  });

  it.each([
    ["=1+2*3^2", 19],
    ["=-2^2", 4],
    ["=(1+2)*3%", 0.09],
    ['="a"&1&TRUE', "a1TRUE"],
    ["=SUM(Товари!B2:B4)", 10],
    ["=SUM(Товари!B:B)", 10],
    ["=SUMPRODUCT(Товари!B2:B4,Товари!C2:C4)", 155.5],
    ["=SUMPRODUCT((Товари!B2:B4>2)*Товари!C2:C4)", 18.5],
    ['=SUMIF(Товари!B2:B4,">2",Товари!C2:C4)', 18.5],
    ['=COUNTIF(Товари!A2:A4,"*у*")', 2],
    ['=COUNTIFS(Товари!B2:B4,">=3",Товари!C2:C4,"<10")', 1],
    ['=VLOOKUP("груші",Товари!A2:C4,3,FALSE)', 8],
    ['=INDEX(Товари!C2:C4,MATCH("Груші",Товари!A2:A4,0))', 8],
    ['=XLOOKUP("Нема",Товари!A2:A4,Товари!C2:C4,"—")', "—"],
    ['=IFERROR(1/0,"немає")', "немає"],
    ["=1/0", "#DIV/0!"],
    ["=NOPE(1)", "#NAME?"],
    ["=1+", "#ERROR!"],
    ["=Нема!A1", "#REF!"],
    ["=A1", "#CYCLE!"],
    ["=IF(1>2,1)", false],
    ["=ROUND(2.345,2)", 2.35],
    ["=ROUND(1.005,2)", 1.01],
    ["=MIN(3,-2)", -2],
    ["=MEDIAN(1,5,3)", 3],
    ["=STDEV(1,2,3,4)", Math.sqrt(5 / 3)],
    ["=YEAR(Товари!D2)", 2026],
    ["=MONTH(EOMONTH(Товари!D2,1))", 2],
    ['=TEXT(1234.5,"#,##0.00")', "1,234.50"],
    ['=TEXT(TODAY(),"dd.mm.yyyy")', "26.12.2026"],
    ['=TEXTJOIN(", ",TRUE,Товари!A2:A3)', "Яблука, Груші"],
    ["=SUM(0.1,0.2)", 0.3],
    ["=PMT(0,10,100)", -10],
  ])("calculates %s", (formula, expected) => {
    const value = result(formula, goods);
    if (typeof expected === "number") expect(value).toBeCloseTo(expected, 10);
    else expect(value).toBe(expected);
  });

  it("survives long chains and shows values for people", () => {
    const book = parseBook(
      `1\n${Array.from({ length: 4_000 }, (_, row) => `=A${row + 1}+1`).join("\n")}`,
    );
    expect(new SheetCalc(book).cell(0, 4_000, 0).value).toBe(4_001);
    const show = (raw: string, style = {}) => {
      const page = parseBook(raw);
      return showCell(
        new SheetCalc(page, now).cell(0, 0, 0),
        style,
        "uk",
      ).replace(/[\u00a0\u202f]/g, " ");
    };
    expect(show("1234.5")).toBe("1234,5");
    expect(show("1234.5", { format: "number", digits: 2 })).toBe("1 234,50");
    expect(show("1234.5", { format: "uah" })).toBe("1 234,50 ₴");
    expect(show("2026-02-05")).toBe("05.02.2026");
    expect(show("=DATE(2026,2,5)+1")).toBe("06.02.2026");
    expect(show("12.5%")).toBe("12,5 %".replace(" %", "%"));
    expect(show("007")).toBe("007");
    expect(show("0501234567")).toBe("0501234567");
    expect(show("=0.1+0.2")).toBe("0,3");
  });

  it("moves references together with cells", () => {
    expect(shiftFormula("=A1+$B$2*C$3", 2, 1)).toBe("=B3+$B$2*D$3");
    expect(shiftFormula("=A1", -1, 0)).toBe("=#REF!");
    const resize = (value: string, at: number, count: number) =>
      resizeFormula(value, true, "Calc", "row", at, count);
    expect(resize("=SUM(A2:A5)+A9", 3, 2)).toBe("=SUM(A2:A7)+A11");
    expect(resize("=SUM(A2:A5)+A9", 1, -2)).toBe("=SUM(A2:A3)+A7");
    expect(resize("=A2", 1, -1)).toBe("=#REF!");
    expect(resize("=Інший!A9", 0, 1)).toBe("=Інший!A9");
    expect(renameInFormula("=SUM(Old!A1:A2)", "old", "Мій лист")).toBe(
      "=SUM('Мій лист'!A1:A2)",
    );
  });
});

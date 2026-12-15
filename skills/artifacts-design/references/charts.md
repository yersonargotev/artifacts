# Charts with several series

Read this before you write a chart with several series, or an `area`, `stacked`, or `scatter` chart. The rest of `<chart>` is in the skill: `label`, `unit`, and `<data value>`, whose text is its label.

`type` is one of:

- `line`: a line per series over the labels.
- `area`: the series stacked from zero, each filled under its line.
- `stacked`: one horizontal bar per label, split into a segment per series, with the total beside it.
- `scatter`: points placed by `x` along the bottom and `value` up the side.

`bar` and `donut` draw one series.

For two to six series, put each series in a `<series name>` that holds its `<data>`. The chart draws each series in its own color and names the series in a legend.

Give every series the same labels in the same order. A label that a series leaves out draws as a gap in a line and as zero in a stack, and the table says `sin dato`. `area` and `stacked` draw a negative value as zero, but the table keeps the written value.

One series takes no `<series>`. Write its `<data>` straight inside `<chart>`, and let `label` name it.

A `scatter` point is `<data x value>`. `x` is a plain number, like `value`, and the point's text names it.

```html
<chart type="stacked" label="Spend per day and item" unit="COP"><series name="Transport"><data value="60000">Saturday</data><data value="25000">Sunday</data></series><series name="Food"><data value="45000">Saturday</data><data value="38000">Sunday</data></series></chart>
```

```html
<chart type="scatter" label="Price against distance" unit="COP"><series name="Hotels"><data x="0.4" value="210000">Lake Hotel</data><data x="4.1" value="120000">Hill Hotel</data></series><series name="Hostels"><data x="1.5" value="70000">Plaza Hostel</data></series></chart>
```

Saving reports these mistakes with `invalid_input` and changes nothing:

| Fails | Message includes | Fix |
| --- | --- | --- |
| `<chart type="bar" label="Spend"><series name="Cash"><data value="1">Mon</data></series><series name="Card"><data value="2">Mon</data></series></chart>` | `but a bar chart draws one` | Use `stacked`, `line`, or `area` for several series. |
| `<chart type="line" label="Visits"><series name="Web"><data value="1">Jan</data></series></chart>` | `holds one <series>` | Write the `<data>` straight inside `<chart>`. |
| `<chart type="line" label="Visits"><data value="1">Jan</data><series name="Web"><data value="2">Jan</data></series></chart>` | `holds both <data> and <series>` | Put every `<data>` in a `<series>`. |
| `<chart type="scatter" label="Price"><data value="1">Inn</data></chart>` | `is missing its x attribute` | Give every scatter point `x`, or use `line` for labeled values. |
| `<chart type="line" label="Visits"><data x="1" value="2">Jan</data></chart>` | `takes x only in a scatter chart` | Remove `x`, or use `scatter`. |

A chart takes at most six series; a seventh fails with `tells at most 6 apart`.

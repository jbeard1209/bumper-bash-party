// The prompt players give another chat (with their notes or files) so it answers in exactly
// the format the importer reads. Shown on the Import screen with a Copy button.
export const PROMPT = `I'm turning everything in this chat (and every file I uploaded) into a study game. Write quiz cards from ALL of it. Don't skip anything, and use exact numbers.

Write 150+ cards in ONE json code block, exactly in this format:

{"deck":"My deck","cards":[
 {"type":"term","term":"NPV","def":"Net present value: ...","topic":"Valuation","diff":1,"src":"Slide 5"},
 {"type":"mc","q":"What discount rate does the model use?","a":"8%","wrong":["6%","10%","12%"],"topic":"Assumptions","diff":1,"src":"Inputs tab","why":"short explanation"},
 {"type":"num","q":"What is the NPV (in $ millions)?","a":1234,"tol":"2%","unit":"$M","topic":"Outputs","diff":2},
 {"type":"calc","q":"Given X and Y, compute ...","a":42.5,"tol":"1%","unit":"$","formula":"...","steps":"1) ... 2) ...","topic":"Mechanics","diff":3},
 {"type":"tf","q":"The model assumes ...","a":true,"why":"...","topic":"Assumptions","diff":1},
 {"type":"blank","q":"The forecast runs ___ years.","a":"10","alt":["ten"],"topic":"Assumptions","diff":1},
 {"type":"order","q":"Put the steps in order","items":["first","second","third","fourth"],"topic":"Mechanics","diff":2},
 {"type":"qa","q":"Why did you choose ...?","a":"short answer","alt":["other accepted answers"],"topic":"Q&A","diff":2}
]}

Rules: use every type, mostly mc, num, calc and term. "a" is always the right answer; "wrong" gives 3 believable wrong answers (close numbers, real terms). "tol" is the allowed error for numbers ("2%" or an absolute like 0.5). "diff" is 1 easy, 2 medium, 3 hard. "topic" groups cards. "src" is where it comes from (slide number, sheet, cell, page). Cover every number, every slide and every likely question. Valid JSON only inside the block. If you run out of room, stop at the end of a card, close the JSON, and I'll say "continue" for more in the same format.

(Notes in Markdown also import: tables, "**Q1. Question?**" with bullet answers, and "- **Term:** definition" glossaries.)`;

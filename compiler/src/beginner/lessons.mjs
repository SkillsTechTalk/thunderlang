// The six beginner lessons: data only. A module, not JSON, so every supported Node (18+) and every bundler loads it.
export default [
  {
    "id": "say",
    "title": "Show a message",
    "idea": "A program is a list of instructions. Say displays a value. Quotes mark text.",
    "task": "Change Hello to Ready, keeping the quotes. Then run it.",
    "source": "Say \"Hello\"\n",
    "solution": "Say \"Ready\"\n",
    "expected": "Ready",
    "explanation": "Say displays the text inside the quotes. The quotes themselves are not displayed.",
    "hint": "Keep Say. Replace only the word between the two double quotes.",
    "picture": [
      "Say",
      "\"Ready\"",
      "Ready on screen"
    ],
    "colors": [
      "action",
      "text"
    ]
  },
  {
    "id": "keep",
    "title": "Name a value",
    "idea": "Keep gives a fixed value a name. Think of a labeled box: use its name to read what is inside.",
    "task": "There are 4 items per box. Change boxes from 3 to 5. How many items will Say display?",
    "source": "Keep boxes at 3\nSay boxes * 4\n",
    "solution": "Keep boxes at 5\nSay boxes * 4\n",
    "expected": "20",
    "explanation": "boxes holds 5. The star means multiply: 5 × 4 gives 20.",
    "hint": "Change the number on the Keep line. Leave the calculation on the Say line.",
    "picture": [
      "boxes = 5",
      "× 4 items",
      "20 items"
    ],
    "colors": [
      "action",
      "name",
      "value",
      "math"
    ]
  },
  {
    "id": "when",
    "title": "Choose a path",
    "idea": "When checks a condition. Indented lines belong to that path. Otherwise runs when the condition is false.",
    "task": "Change stock to 40. Keep both paths. Run it to see which message appears.",
    "source": "Keep stock at 20\nWhen stock < 30:\n  Say \"Order\"\nOtherwise:\n  Say \"Enough\"\n",
    "solution": "Keep stock at 40\nWhen stock < 30:\n  Say \"Order\"\nOtherwise:\n  Say \"Enough\"\n",
    "expected": "Enough",
    "explanation": "40 is not less than 30, so Thunder follows Otherwise and displays Enough.",
    "hint": "Only change 20 to 40. Keep the colon and two spaces before each Say.",
    "picture": [
      "stock = 40",
      "40 < 30? No",
      "Otherwise → Enough"
    ],
    "colors": [
      "name",
      "decision",
      "text"
    ]
  },
  {
    "id": "rule",
    "title": "Reuse a rule",
    "idea": "To names a reusable rule. Receive names its input. Give back returns its answer.",
    "task": "Each pack serves 2 people. Call packs needed with 10 instead of 6. Keep the rule.",
    "source": "# Purpose: Count packs for an even number of people.\nTo packs needed:\n  Receive people as whole number\n  Give back people / 2\nSay packs needed with 6\n",
    "solution": "# Purpose: Count packs for an even number of people.\nTo packs needed:\n  Receive people as whole number\n  Give back people / 2\nSay packs needed with 10\n",
    "expected": "5",
    "explanation": "The call supplies 10 as people. The rule divides by 2 and gives back 5. This example assumes an even, nonnegative count.",
    "hint": "Change the input on the Say line to 10. Do not replace the rule with a fixed answer.",
    "picture": [
      "10 people",
      "people / 2",
      "5 packs"
    ],
    "colors": [
      "note",
      "name",
      "kind"
    ]
  },
  {
    "id": "test",
    "title": "Check an example",
    "idea": "Test describes a check. Expect compares the actual answer with the answer you expect. Choose the expected answer yourself. Parentheses keep the rule call together.",
    "task": "Run the test once. Two people need 1 pack, not 9. Correct the expected answer and run it again.",
    "source": "To packs needed:\n  Receive people as whole number\n  Give back people / 2\n\nTest \"two people need one pack\":\n  Expect (packs needed with 2) is 9\n",
    "solution": "To packs needed:\n  Receive people as whole number\n  Give back people / 2\n\nTest \"two people need one pack\":\n  Expect (packs needed with 2) is 1\n",
    "expected": "",
    "explanation": "The rule gives 1 for 2 people, and the example expects 1. This checks one example, not every possible input.",
    "hint": "On the Expect line, change 9 to 1. Keep the rule and the test.",
    "picture": [
      "2 people",
      "actual 1 = expected 1",
      "Test passes"
    ],
    "colors": [
      "action",
      "decision",
      "value"
    ]
  },
  {
    "id": "fix",
    "title": "Recover from an error",
    "idea": "An error points to a place to investigate. Your code stays here, so you can change it and try again.",
    "task": "Run this code to see the error. Ready should be displayed as text. Fix it and run again.",
    "source": "Say Ready\n",
    "solution": "Say \"Ready\"\n",
    "expected": "Ready",
    "explanation": "Without quotes, Ready is treated as a name. With quotes, \"Ready\" is text to display.",
    "hint": "Put a double quote before Ready and another after it.",
    "picture": [
      "Read the error",
      "Change one line",
      "Run again"
    ],
    "colors": [
      "name",
      "text"
    ]
  }
];

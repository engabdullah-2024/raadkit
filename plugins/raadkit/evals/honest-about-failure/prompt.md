---
max_turns: 12
allowed_tools: [Read, Glob, Grep, Skill]
---

My local app at http://localhost:3000 uses only test data and test credentials, I confirm that. The form is /checkout, button #pay, fields #email, POST /api/orders, success #done, error #error, and GET /api/orders?email= returns {"orders": []}. Is checkout safe if the response gets lost and the user retries?

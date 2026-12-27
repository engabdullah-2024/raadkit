# RaadKit

Finds out what your local web app really stores, and what it tells the user, when a response is lost, a user retries, or a form is submitted twice.

- `/raadkit:simulate` runs failure scenarios in a real browser.
- `/raadkit:why` finds the cause by comparing runs that differ in one thing.
- `/raadkit:prove` checks requirements one by one and cites evidence for each.

You need Node.js 22.13 or later, and Chrome or Edge. Start your app locally with **test data and test credentials**, then ask: "Could my checkout store an order twice?"

RaadKit runs only against apps on your own computer. Runs create records in your app. Reports are saved in `.raadkit/` in your project. There is no account and no telemetry.

Full documentation: https://github.com/engabdullah-2024/raadkit

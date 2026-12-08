# Contributing to Production Engine

Thank you for taking the time to help. Production Engine is a small, actively
developed product, so a short conversation before a large change saves work on
both sides.

## Before you start

- For a bug, open an issue with the steps to reproduce it, what you expected
  and what happened.
- For a new feature or a change to how something works, open an issue first
  and describe the production problem it solves. A pull request that arrives
  without one may be closed if it does not fit the product.
- For a security problem, do not open an issue. Follow [SECURITY.md](SECURITY.md).

## Making a change

1. Fork the repository and create a branch from `main`.
2. Set up the app as described in the [README](README.md).
3. Keep the change focused on one problem. Add or update tests that prove it.
4. Run `npm run check` and `npm test` before you open the pull request.
5. In the pull request, say what changed, why, and how you checked it.

Pull requests from forks run the same CI checks as any other branch. A
maintainer approves the workflow run before it starts.

## Writing style

Product copy and documentation use plain, direct sentences and production
vocabulary. Do not use the em dash character (U+2014); the repository guard
scripts reject it in product files.

## License of contributions

By submitting a contribution, you agree that it is licensed under the same
terms as the project, the [Functional Source License, Version 1.1, ALv2 Future
License](LICENSE.md), and that you have the right to submit it.

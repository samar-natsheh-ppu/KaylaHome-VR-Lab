# Project rules

- Read the assigned Jira story and its acceptance criteria before implementing. One bounded ticket at a time: check the plan, build and test the actual code, inspect the changes, record real evidence.
- This lab is separate from the graduation project. Use only the approved scope and original or verified redistributable assets. Do not assume reuse rights.
- Stack: JavaScript, HTML/CSS, Three.js, WebXR, Node.js with Express, PostgreSQL through the Sequelize ORM (team decision; the SQL files in `database/` define the schema), JWT, Node.js test runner, Docker Compose, GitHub Actions. Do not add other frameworks, ORMs or languages without a team decision.
- Follow the SRS requirements (FR, BR, NFR), the layers (routes/controllers, services, repositories) and the four-table data model. Add no extra product features.
- Hand tracking on the real headset is not yet verified. Do not claim compatibility until it has been tested on the device.
- Branch `feature/<JIRA-KEY>-description` from `main`. Commit messages include the key. Each student commits from her own account; the other student reviews. No direct pushes to `main`.
- Report only tests that actually ran. Keep secrets in private environment variables and out of Git and logs.
- The responsible student must understand the code and be able to change it by hand. Keep code small and explain the relevant decisions and tests after each task.
- Private reports, instructor materials and diagnostic logs never enter this repository. No destructive actions and no work in unrelated repositories.

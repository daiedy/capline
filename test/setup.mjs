// A test run must not inherit the project of the session that starts it: without these variables
// repoRoot() answers from the working directory, and every test that needs a project names it.
delete process.env.CLAUDE_PROJECT_DIR;
delete process.env.CLAUDE_PLUGIN_ROOT;

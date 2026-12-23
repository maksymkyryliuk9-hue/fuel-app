// Used by test files that start with `@vitest-environment client`: runs them with Svelte's browser build, so $state copies and effects behave as they do in the app.
// (In plain Node, Svelte compiles for the server, where effects don't run and $state.snapshot copies nothing.)
export default {
  name: 'client',
  transformMode: 'web',
  setup: () => ({ teardown() {} })
};

/** Immutable identity for this independently maintained community distribution. */
export const PRODUCT = Object.freeze({
  packageName: '@iammedved/codex-graft',
  displayName: 'Graft Bridge for Codex — Community',
  version: '0.1.0',
  isOfficial: false,
  affiliationNotice: 'Unofficial community project; not affiliated with or endorsed by OpenAI or NanoNets.',
  repository: Object.freeze({ url: 'https://github.com/iammedved/testbytest.git' }),
  cliAliases: Object.freeze(['graft', 'codex-graft'] as const),
  upstream: Object.freeze({
    name: 'NanoNets/Graft',
    version: '0.10.0',
    commit: 'fecbd71425347eee188137385b7d106e2bfd634a',
  }),
});

# Changelog

## [1.0.0](https://github.com/inkandale/innkeeper/compare/v1.0.0...v1.0.0) (2026-12-05)


### Features

* **db:** refuse a database a newer Innkeeper migrated ([8fdf397](https://github.com/inkandale/innkeeper/commit/8fdf3971b44813a0c382586bb5157a2772e02631))
* **sync:** settle source updates on edit; stop following gone sources ([03cab63](https://github.com/inkandale/innkeeper/commit/03cab63c542888cb2b7e2ebd0b565b30a3d1ad6d))


### Bug Fixes

* **api:** OAuth and MCP clients can't mint tokens, install plugins, or restore ([3e74541](https://github.com/inkandale/innkeeper/commit/3e745414a2f394ad250547342eb6da3b29398e06))
* **jobs:** retry a failed finish so another worker doesn't rerun the job ([1dbe774](https://github.com/inkandale/innkeeper/commit/1dbe7742d36a3b0014a8fd47bf8838251bda3b9d))
* **merge:** don't show differences the content hash ignores ([451efd5](https://github.com/inkandale/innkeeper/commit/451efd5d126d8ae72a6fe10acdc53479ae031536))
* **sync:** start a sync for one app instead of joining another app's ([a8e787a](https://github.com/inkandale/innkeeper/commit/a8e787a9b21c5a51dc32b29fcd1274bdb41f8984))
* **web:** ask in the app before leaving unsaved edits, and polish the wizard ([9af658f](https://github.com/inkandale/innkeeper/commit/9af658f060646a855e762a8f0318120809b833f4))
* **web:** first-run screens report an unreachable server and name login plugins ([2c426e1](https://github.com/inkandale/innkeeper/commit/2c426e12cc83fa7f72434a230c9a26808e122784))

# 4. Commit packed source data and generate tiles in the browser

**Decision.** A TypeScript packer reduces CityGML and OSM to about 50 MB of committed binary files. Web workers build meshes, colliders, sockets, props and ground maps from them. Replaces [0002](0002-offline-tiles.md) and its Python pipeline.
**Why.** The 2 GB of finished tiles could not be deployed to Vercel or kept in git, so the app only ran on the machine that built them. Now a clone or a deployment is complete, in one language.
**Alternatives.** Object storage for the finished tiles (a second service to run and pay for); a fictional procedural city (loses the real New York).
**Cost.** Workers spend up to about 0.1 s per tile, and each repack adds up to 50 MB to git history, so repack only when the data or format changes.

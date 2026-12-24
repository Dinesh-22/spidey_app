# 2. Bake the city offline into three tile levels

**Superseded by [0004](0004-generate-in-browser.md).**

**Decision.** Python converts CityGML and OSM into gzip binary tiles with colliders, sockets, props and road graph included; a worker decodes them.
**Why.** Source data is about 14 GB of XML. Parsing or meshing it in the browser would break the frame budget.
**Alternatives.** glTF + 3D Tiles (standard tooling, but no place for sockets or collision and larger files); runtime extrusion from footprints (loses LoD2 roofs).
**Cost.** A custom format to maintain, and the server must restart after a bake.

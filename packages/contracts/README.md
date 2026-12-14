# Artifacts contracts

`@yargote/artifacts-contracts` contains strict domain schemas, types, `ArtifactError`, snapshot serialization, and pure retained-edit helpers. It has no database, ZIP, server, or CLI dependency. It hashes with `@noble/hashes` and uses no Node `Buffer` or `crypto.subtle`, so it also runs on React Native's Hermes engine. Node 24 or later is required.

```sh
npm install @yargote/artifacts-contracts@0.1.0-beta.12
```

The root export contains domain schemas and types. `snapshotSchema` accepts `metadata.custom` as any JSON value nested at most 64 levels of arrays and objects. It measures the depth without recursion before it validates the value, so a deeper value is invalid input and not a stack overflow. `/workflow` contains `prepareArtifactEdit`, `batchCommandSchema` and `prepareBatch`, revision comparison, and the lean and compact projections. `/serialization` contains canonical JSON and SHA-256. `/http` contains HTTP response schemas, identity, canonical resource validation, and route URL helpers.

`/lean` owns the lean form. `elisionThreshold` is 1024. `elideDataUris(text)` replaces each `data:` URI longer than that many UTF-8 bytes with `formatMarker(sha256, size)`, the text `elided:sha256:<64 lowercase hex>:<bytes>`, where both values describe the exact URI text. `parseMarkers`, `hasMarkers`, `replaceMarkers`, and `dataUris` read that grammar, and `restoredTextBytes` gives a text's length once its markers are restored. `fileSchema` is a file with `data`, `elidedFileSchema` is `{ path, mediaType, encoding, sha256, size }` where `sha256` and `size` describe the decoded bytes, and `snapshotFileSchema` accepts either. The root `leanSnapshotSchema` takes either file form and is the snapshot of create, update, and batch create and update input. `snapshotSchema` takes only complete files and is what the store saves. `snapshotBytes` counts a marker at its `<bytes>` and an elided file at its `size`. `responseModes` lists `lean`, `full`, and `compact`. `/http` adds `leanRevisionSchema`, `leanArtifactReadSchema`, and `leanHistoryResultSchema`, and `ArtifactErrorCode` includes `unresolved_elision`.

`protectedResourceMetadataSchema` accepts standard protected-resource metadata and an optional `artifacts_rest_resource`. The relation names the exact absolute canonical REST OAuth resource URL. It may name the resource itself or one distinct REST resource. Metadata for the distinct resource may omit the relation or name itself, but cannot name another resource.

`slugSchema` validates page slugs such as `concepts/rag` without normalizing them. `readSchema` takes exactly one of `artifactId` or a `{ project, slug }` locator, and `readByIdSchema` takes only an ID. `moveSchema` takes `project`, `slug`, or both, each optional and nullable. `moveResultSchema` is unchanged. `ArtifactRead` and the HTTP summary schema include `slug`, and `ArtifactErrorCode` includes `slug_conflict`.

`searchSchema` takes a trimmed `query` of 1 to 256 characters, optional `project`, `limit` from 1 to 25 with default 10, and an opaque decimal `cursor`. `searchResultSchema` holds `items` of `searchHitSchema`, `{ artifactId, project, slug, title, snippet, rank }`, and a nullable `nextCursor`.

`batchSchema` takes a `requestId` and 1 to 25 `operations` of `batchOperationSchema`, a union on `op` of `create`, with the create fields, `update`, with a complete or lean `snapshot`, an optional `expectedRevisionId`, and the `readSchema` locator rule, and `move`, with the nullable `moveSchema` fields and exactly one of `artifactId` or `from: { project?, slug }`. Its refinement caps the sum of `snapshotBytes` over the snapshot-bearing operations at 4 MiB. `snapshotBytes` counts decoded content and metadata exactly as the 1 MiB revision limit does. `batchResultSchema` holds `results` of `{ index, artifactId, revisionId }`.

`@artifacts/artifacts` does not re-export these implementations. Every caller imports them from this package, so the store and REST packages share one `ArtifactError` runtime.

This package is MIT licensed. The license applies to this package and does not license the private Artifacts application repository.

`shareSchema` accepts optional `notify` and `requireNew: true` without defaults. `shareResultSchema` remains the strict five-field grant shape used by lists. `shareCommandResultSchema` adds an optional immutable notification disposition for commands. Plain and explicit-false requests return the original grant shape. An absent flag and an explicit false remain distinct receipt arguments.

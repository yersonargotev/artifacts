ALTER TABLE `artifact_revision` ADD `bytes` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
-- The backfill counts what snapshotBytes counts: the metadata JSON, the content text, and each file's path, media type, and decoded data. Revisions are immutable, so the trigger steps aside for this one update.
DROP TRIGGER `artifact_revision_immutable`;--> statement-breakpoint
UPDATE `artifact_revision` SET `bytes` =
  length(cast(json_extract(`snapshot`, '$.metadata') AS blob))
  + length(cast(json_extract(`snapshot`, '$.content.text') AS blob))
  + (SELECT coalesce(sum(
      length(cast(json_extract(value, '$.path') AS blob))
      + length(cast(json_extract(value, '$.mediaType') AS blob))
      + CASE json_extract(value, '$.encoding')
          WHEN 'base64' THEN length(json_extract(value, '$.data')) / 4 * 3 - (json_extract(value, '$.data') LIKE '%=') - (json_extract(value, '$.data') LIKE '%==')
          ELSE length(cast(json_extract(value, '$.data') AS blob))
        END), 0)
    FROM json_each(`snapshot`, '$.files'));--> statement-breakpoint
CREATE TRIGGER artifact_revision_immutable
BEFORE UPDATE ON artifact_revision
BEGIN
  SELECT RAISE(ABORT, 'Artifact revisions are immutable');
END;--> statement-breakpoint
CREATE INDEX `artifact_revision_bytes_idx` ON `artifact_revision` (`artifact_id`,`bytes`);

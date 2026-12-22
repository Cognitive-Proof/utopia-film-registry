-- Fictional test data
INSERT INTO film VALUES ('https://film.example/f/1','Tidal Glass','feature',2025,NULL,NULL);
INSERT INTO localized_title VALUES ('https://film.example/f/1','Verre de marée','fr','FR','theatrical');
INSERT INTO edition VALUES ('cut:1','https://film.example/f/1','Festival cut',5400),('cut:2','https://film.example/f/1','Extended cut',6000);
INSERT INTO release_event VALUES ('release:1','cut:1','CA','festival','2025-09-01',NULL,5400),
 ('release:2','cut:1','GB','digital','2026-01-02',NULL,5184);
INSERT INTO party VALUES ('party:1','person','Kai Vale');
INSERT INTO party VALUES ('party:2','person','Ren Stone'),('party:3','person','Sam Reef'),
 ('party:4','organization','Harbor Light Studio');
INSERT INTO credit(id,film_id,party_id,job,credited_as,character_name,billing_order,status) VALUES
 ('credit:1','https://film.example/f/1','party:1','director','K. Vale',NULL,1,'credited'),
 ('credit:2','https://film.example/f/1','party:1','screenplay','Kai Vale',NULL,2,'credited'),
 ('credit:3','https://film.example/f/1','party:2','actor','Ren Stone','Mara',1,'credited'),
 ('credit:4','https://film.example/f/1','party:2','actor','Ren Stone','Mira',1,'credited'),
 ('credit:5','https://film.example/f/1','party:4','production_company','Harbor Light Studio',NULL,1,'credited');
INSERT INTO credit(id,edition_id,party_id,job,status,unit_name) VALUES
 ('credit:6','cut:2','party:3','camera_operator','uncredited','Second unit');
INSERT INTO credit(id,edition_id,party_id,job,status,credited_as,character_name,language_tag) VALUES
 ('credit:7','cut:2','party:3','voice_actor','credited','S. Reef','Mara','fr');
SELECT section,department,role,coalesce(credited_as,display_name) AS contributor,character_name,status
FROM film_credits WHERE film_id='https://film.example/f/1' AND (edition_id IS NULL OR edition_id='cut:2')
ORDER BY section, billing_order IS NULL,billing_order,credit_id;
INSERT INTO claim VALUES ('claim:1','https://film.example/f/1','https://schema.org/name','"Tidal Glass"','https://film.example/submission/1','2026-01-01T00:00:00Z',NULL,NULL,NULL,NULL);
SELECT original_title,label,territory,coalesce(r.runtime_seconds,e.runtime_seconds) AS seconds
FROM film f JOIN edition e ON f.id=e.film_id LEFT JOIN release_event r ON e.id=r.edition_id ORDER BY e.id,r.id;

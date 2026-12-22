-- SQLite reference model. Enable foreign keys on every connection.
PRAGMA foreign_keys = ON;
BEGIN;
CREATE TABLE film (
 id TEXT PRIMARY KEY NOT NULL, -- stable public URI
 original_title TEXT NOT NULL CHECK(length(trim(original_title))>0),
 kind TEXT NOT NULL CHECK(kind IN ('feature','short','other','unknown')),
 production_year INTEGER CHECK(production_year BETWEEN 1800 AND 9999),
 synopsis TEXT,
 superseded_by TEXT REFERENCES film CHECK(superseded_by <> id)
);
CREATE TABLE localized_title (
 film_id TEXT NOT NULL REFERENCES film, title TEXT NOT NULL,
 language TEXT NOT NULL DEFAULT 'und', territory TEXT NOT NULL DEFAULT '001',
 usage TEXT NOT NULL, PRIMARY KEY(film_id,title,language,territory,usage)
);
CREATE TABLE film_term (
 film_id TEXT NOT NULL REFERENCES film,
 facet TEXT NOT NULL CHECK(facet IN ('genre','production_country','original_language')),
 value TEXT NOT NULL, PRIMARY KEY(film_id,facet,value)
);
CREATE TABLE edition (
 id TEXT PRIMARY KEY NOT NULL, film_id TEXT NOT NULL REFERENCES film,
 label TEXT NOT NULL, runtime_seconds INTEGER CHECK(runtime_seconds>0)
);
CREATE TABLE party (
 id TEXT PRIMARY KEY NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('person','organization')),
 display_name TEXT NOT NULL
);
-- Local starter vocabulary. Extend without changing the credit schema.
CREATE TABLE credit_job (
 code TEXT PRIMARY KEY NOT NULL,
 section TEXT NOT NULL CHECK(section IN ('cast','crew','company','thanks')),
 department TEXT NOT NULL, label TEXT NOT NULL
);
INSERT INTO credit_job VALUES
('actor', 'cast', 'Cast', 'actor'),
('voice_actor', 'cast', 'Cast', 'voice actor'),
('narrator', 'cast', 'Cast', 'narrator'),
('self', 'cast', 'Cast', 'self'),
('performance_capture', 'cast', 'Cast', 'performance capture'),
('director', 'crew', 'Directing', 'director'),
('first_assistant_director', 'crew', 'Directing', 'first assistant director'),
('second_unit_director', 'crew', 'Directing', 'second unit director'),
('script_supervisor', 'crew', 'Directing', 'script supervisor'),
('screenplay', 'crew', 'Writing', 'screenplay'),
('story', 'crew', 'Writing', 'story'),
('adaptation', 'crew', 'Writing', 'adaptation'),
('source_author', 'crew', 'Writing', 'source author'),
('producer', 'crew', 'Production', 'producer'),
('executive_producer', 'crew', 'Production', 'executive producer'),
('line_producer', 'crew', 'Production', 'line producer'),
('production_manager', 'crew', 'Production', 'production manager'),
('production_assistant', 'crew', 'Production', 'production assistant'),
('casting_director', 'crew', 'Casting', 'casting director'),
('director_of_photography', 'crew', 'Camera', 'director of photography'),
('camera_operator', 'crew', 'Camera', 'camera operator'),
('first_assistant_camera', 'crew', 'Camera', 'first assistant camera'),
('gaffer', 'crew', 'Lighting', 'gaffer'),
('best_boy_electric', 'crew', 'Lighting', 'best boy electric'),
('key_grip', 'crew', 'Grip', 'key grip'),
('dolly_grip', 'crew', 'Grip', 'dolly grip'),
('production_designer', 'crew', 'Art', 'production designer'),
('art_director', 'crew', 'Art', 'art director'),
('set_decorator', 'crew', 'Art', 'set decorator'),
('property_master', 'crew', 'Art', 'property master'),
('costume_designer', 'crew', 'Costume', 'costume designer'),
('wardrobe_supervisor', 'crew', 'Costume', 'wardrobe supervisor'),
('hair_stylist', 'crew', 'Hair and Makeup', 'hair stylist'),
('makeup_artist', 'crew', 'Hair and Makeup', 'makeup artist'),
('editor', 'crew', 'Editorial', 'editor'),
('assistant_editor', 'crew', 'Editorial', 'assistant editor'),
('colorist', 'crew', 'Editorial', 'colorist'),
('production_sound_mixer', 'crew', 'Sound', 'production sound mixer'),
('boom_operator', 'crew', 'Sound', 'boom operator'),
('sound_designer', 'crew', 'Sound', 'sound designer'),
('foley_artist', 'crew', 'Sound', 'foley artist'),
('re-recording_mixer', 'crew', 'Sound', 're-recording mixer'),
('composer', 'crew', 'Music', 'composer'),
('music_supervisor', 'crew', 'Music', 'music supervisor'),
('songwriter', 'crew', 'Music', 'songwriter'),
('musician', 'crew', 'Music', 'musician'),
('stunt_coordinator', 'crew', 'Stunts', 'stunt coordinator'),
('stunt_performer', 'crew', 'Stunts', 'stunt performer'),
('stunt_double', 'crew', 'Stunts', 'stunt double'),
('visual_effects_supervisor', 'crew', 'Visual Effects', 'visual effects supervisor'),
('compositor', 'crew', 'Visual Effects', 'compositor'),
('special_effects_supervisor', 'crew', 'Special Effects', 'special effects supervisor'),
('animation_director', 'crew', 'Animation', 'animation director'),
('animator', 'crew', 'Animation', 'animator'),
('location_manager', 'crew', 'Locations', 'location manager'),
('production_company', 'company', 'Companies', 'production company'),
('visual_effects_vendor', 'company', 'Companies', 'visual effects vendor'),
('post-production_facility', 'company', 'Companies', 'post-production facility'),
('special_thanks', 'thanks', 'Acknowledgments', 'special thanks');

CREATE TABLE credit (
 id TEXT PRIMARY KEY NOT NULL, film_id TEXT REFERENCES film, edition_id TEXT REFERENCES edition,
 party_id TEXT NOT NULL REFERENCES party, job TEXT NOT NULL REFERENCES credit_job(code), credited_as TEXT,
 character_name TEXT, billing_order INTEGER CHECK(billing_order>0),
 status TEXT NOT NULL DEFAULT 'unknown' CHECK(status IN ('credited','uncredited','unknown')),
 printed_job TEXT, unit_name TEXT, language_tag TEXT, source_uri TEXT,
 CHECK(status <> 'uncredited' OR (credited_as IS NULL AND billing_order IS NULL)),
 CHECK((film_id IS NULL) <> (edition_id IS NULL))
);
CREATE INDEX credits_by_party ON credit(party_id);
CREATE INDEX credits_by_film ON credit(film_id);
CREATE INDEX credits_by_edition ON credit(edition_id);
CREATE VIEW film_credits AS
SELECT coalesce(c.film_id,e.film_id) AS film_id, c.edition_id, c.id AS credit_id,
 j.section, j.department, c.job, coalesce(c.printed_job,j.label) AS role,
 p.id AS party_id, p.display_name, c.credited_as, c.character_name, c.billing_order,
 c.status, c.unit_name, c.language_tag, c.source_uri
FROM credit c JOIN credit_job j ON j.code=c.job JOIN party p ON p.id=c.party_id
LEFT JOIN edition e ON e.id=c.edition_id;

CREATE TABLE release_event (
 id TEXT PRIMARY KEY NOT NULL, edition_id TEXT NOT NULL REFERENCES edition,
 territory TEXT NOT NULL, channel TEXT NOT NULL, released_on TEXT,
 distributor_id TEXT REFERENCES party, runtime_seconds INTEGER CHECK(runtime_seconds>0)
);
CREATE TABLE classification (
 id TEXT PRIMARY KEY NOT NULL, release_id TEXT NOT NULL REFERENCES release_event,
 board TEXT NOT NULL, category TEXT NOT NULL, classified_on TEXT, advice TEXT, source_uri TEXT NOT NULL
);
CREATE TABLE asset (
 id TEXT PRIMARY KEY NOT NULL, edition_id TEXT NOT NULL REFERENCES edition,
 media_type TEXT NOT NULL, sha256 TEXT NOT NULL UNIQUE
 CHECK(length(sha256)=64 AND sha256 NOT GLOB '*[^0-9a-f]*'), manifest_uri TEXT
);
CREATE TABLE external_id (
 scheme TEXT NOT NULL, value TEXT NOT NULL, film_id TEXT REFERENCES film,
 edition_id TEXT REFERENCES edition, party_id TEXT REFERENCES party,
 source_uri TEXT NOT NULL, PRIMARY KEY(scheme,value),
 CHECK((film_id IS NOT NULL)+(edition_id IS NOT NULL)+(party_id IS NOT NULL)=1)
);
-- Store competing statements separately from the curated projection above.
CREATE TABLE claim (
 id TEXT PRIMARY KEY NOT NULL, subject_uri TEXT NOT NULL, predicate_uri TEXT NOT NULL,
 value_json TEXT NOT NULL CHECK(json_valid(value_json)), source_uri TEXT NOT NULL,
 observed_at TEXT NOT NULL, credential_uri TEXT, issuer_uri TEXT, type_uri TEXT,
 replaces TEXT REFERENCES claim CHECK(replaces<>id),
 CHECK(credential_uri IS NULL OR (issuer_uri IS NOT NULL AND type_uri IS NOT NULL))
);
CREATE TABLE evaluation (
 claim_id TEXT NOT NULL REFERENCES claim, checked_at TEXT NOT NULL, policy_uri TEXT NOT NULL,
 dimension TEXT NOT NULL CHECK(dimension IN ('shape','proof','authorization','status','validity','binding','editorial')),
 outcome TEXT NOT NULL CHECK(outcome IN ('pass','fail','indeterminate','inapplicable')),
 evidence_uri TEXT, reason TEXT NOT NULL,
 PRIMARY KEY(claim_id,checked_at,policy_uri,dimension)
);
CREATE INDEX editions_by_film ON edition(film_id);
CREATE INDEX releases_by_edition ON release_event(edition_id,territory);
CREATE INDEX claims_by_subject ON claim(subject_uri,predicate_uri);
COMMIT;

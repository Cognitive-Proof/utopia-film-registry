# Utopia Film Registry

Draft v1 · Standalone films and shorts

Give the film one permanent URI. Give each cut its own URI, record each distribution event separately, and identify each file by its bytes. A premiere can move and a title can change without changing which film an audience is looking for.

## What the sources tell us

| Evidence | Design decision |
|---|---|
| [IMDb dataset documentation](https://data.imdb.com/non-commercial-datasets/) separates titles, regional aliases, people, principal credits and ratings. | Keep names and identifiers separate. Preserve billing order and character names. Principal credits alone cannot establish a complete credit roll. |
| [TMDB release dates](https://developer.themoviedb.org/reference/movie-release-dates) provides a collection of releases for a movie. | Allow multiple releases in one territory, including festivals, cinema, streaming and reissues. Derive the earliest known release from dated events. |
| The [BBFC Final Cut record](https://www.bbfc.co.uk/release/blade-runner-final-cut-q29sbgvjdglvbjpwwc0xmdiyodqw) lists a 1982 production year, a 2014 release and separate cinema and home runtimes. | Keep production year, classification date and release date distinct. A runtime difference alone cannot identify a new edit. Preserve the measured release runtime. |
| [Schema.org Movie](https://schema.org/Movie) supplies shared public terms for directors, actors, duration and other metadata. | Export a Movie view. Map the display title to name, aliases to alternateName, relevant credits to director and actor, and 5400 seconds to PT1H30M for the selected edition. |

These are public interfaces and examples. The relational design below is a proposal. IMDb labels its downloadable datasets for non-commercial use. This project uses fictional fixtures and imports no catalog data.

## Record boundaries

| Table | What one row means |
|---|---|
| film | One creative work. Require an ID, original title and kind. Allow unknown kind and missing year for early registration. |
| localized_title, film_term | One title with locale and usage, or one genre, production country or original language. Multiple values are normal for co-productions. |
| edition | One editorial version, such as the festival cut. Create an explicitly unidentified edition when sources cannot resolve the cut. |
| release_event, classification | One distribution event for an edition, or one board decision associated with an event. Keep board advice separate from audience scores. |
| party, credit | One person or organization, or one role on a film or edition. A performer playing two characters can have two credits. Preserve the printed name even after a name change. |
| asset | One exact media file belonging to an edition. Re-encoding changes the digest. A manifest location is a reference and requires independent verification. |
| external_id | One scheme-qualified crosswalk to a film, edition or party. Distinguish imdb:title, imdb:name and tmdb:movie. Match the source's level of identification. |
| claim, evaluation | One sourced statement about a URI, and one policy-specific check at a point in time. Keep conflicting statements available for review. |

Use BCP 47 language tags, ISO 3166-1 alpha-2 territories and 001 for worldwide title usage. Use YYYY-MM-DD for known dates and UTC RFC 3339 timestamps for observations. Leave incomplete dates null and preserve the original precision in a source claim. Validate these conventions and controlled vocabularies on ingestion. SQLite enforces the constraints expressed in [schema.sql](schema.sql).

For matching, first resolve known external IDs. Otherwise compare original and localized titles, year, directors and production companies. Route ambiguous matches to review. Remakes get separate IDs. On a confirmed duplicate, redirect the retired URI through superseded_by and prevent cycles in the application. Keep historical credentials intact.

For corrections, append a claim referencing the replaced claim. Record the editorial decision and update the curated tables in one transaction. For example, two distributors reporting different runtimes may both be correct. Check the edition and release before replacing either value. The application must enforce append-only history and resolve subject URIs. The draft does not model series, rights transfers, box office or audience-score histories.

## Review of the CAWG governance proposal

The strongest design choice in the 19 December draft is the separation of meaning, conformance, authority and provenance. Apply it to individual statements. A distributor may be qualified to announce a release while having no authority to confirm a directing credit. Keep the film catalog, public credential definitions and issuer grants independently maintained.

Three changes would make the proposal easier to implement.

1. **Define the exact assertion.** FilmRegistration/v1 means the issuer recognizes the identified work under the stated original title. It conveys no ownership, credit approval or file authenticity. Use separate CastCredit and CrewCredit types. Reserve ReleaseNotice and AssetBinding for future profiles. Check both type-level authority and the issuer's relationship to this film. A general grant alone cannot settle a dispute between productions.
2. **Clarify historical queries in sections 5 and 10.** [Approved TRQP 2.0](https://trustoverip.github.io/tswg-trust-registry-protocol/approved/) already defines context.time for as-of queries. Specify retention, handling of incomplete history and how to compare the evaluated time with the requested time. Keep the draft's inclusive grant start and exclusive revocation boundary. A timestamp after revocation leaves issuance uncertain without further evidence. Record indeterminate separately from denial. Release dates provide no evidence of credential issuance.
3. **Make the section 4 validation contract testable.** Publish an authenticated mapping from type URI to authority, context, shape and resource digests. Pin dependencies and target the actual credential root. Define how unknown terms and extra claims are handled. For this prototype only the original title and film URI are promoted from a registration. Treat other fields as unreviewed. Check proof, status, validity, authorization and any asset binding separately before applying editorial policy.

Avoid public storage of evidence containing private contracts or personal contact details. Use access-controlled evidence references. A later status change should produce a new evaluation while preserving the previous decision.

## Try the draft

Run from this directory with SQLite including JSON support.

```sh
sqlite3 -bail -header -column :memory: '.read schema.sql' '.read example.sql' 'PRAGMA foreign_key_check; PRAGMA integrity_check;'
```

Tidal Glass has two cuts. The festival cut has two releases lasting 5400 and 5184 seconds. The extended cut is visible before it has a release.

[Registration example](registration.jsonld) uses the [W3C VC v2 context](https://www.w3.org/ns/credentials/v2) and [local context](context.jsonld). The film URI identifies the subject. The credential URI identifies this particular statement. All example domains are placeholders. The example is unsigned. The [SHACL shape](registration.ttl) checks a narrow graph profile only.

```sh
python3 -m venv .venv
.venv/bin/pip install pyshacl
curl -fsSL https://www.w3.org/ns/credentials/v2 -o vc-v2.json
.venv/bin/python test_shape.py vc-v2.json
```

The fixture test substitutes local contexts and explicitly targets the root. It expects one passing example and rejects blank, missing and incorrectly typed registrations. It does not implement trusted discovery, proof verification, TRQP or C2PA validation.

## Cast, crew and companies

[TMDB movie credits](https://developer.themoviedb.org/reference/movie-credits), its [jobs directory](https://developer.themoviedb.org/reference/configuration-jobs) and IMDb principal credits informed this local vocabulary. The 59 starter jobs are extensible. Preserve original wording in printed_job even when a normalized job is available.

One party can have many credits. Use one row per contribution and character, sharing billing_order for characters billed together. Order is local to each section. A null order means unknown. Keep the name printed on screen in credited_as. Use status to distinguish known uncredited work from missing information. Store a source link on the credit and attach competing evidence to its URI through claim. The [cast and crew credential definitions](credits-v1/README.md) cover these fields with separate issuer permissions for each type. Verify each claim independently.

Film-wide credits apply across cuts. For different credits on different cuts, enter edition-specific rows for each applicable cut and omit the shared row. Filter language_tag for a particular dub. The view includes reported uncredited contributions. For a printed roll add AND status='credited'.

```sql
SELECT department, role, display_name, credited_as, character_name, billing_order
FROM film_credits
WHERE film_id='https://film.example/f/1'
  AND (edition_id IS NULL OR edition_id='cut:2')
  AND section='cast'
ORDER BY billing_order IS NULL, billing_order, credit_id;
```

Use section='crew' for departmental listings, 'company' for organizations providing production services, and 'thanks' for acknowledgments. Query by party_id for a filmography. Count distinct party_id for unique contributors. In the example, Ren Stone plays two characters and counts once.

This schema initializes a fresh database. Existing databases need a migration to map free-text jobs to credit_job codes and add the new fields.

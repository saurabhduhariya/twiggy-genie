# v1 evidence

Unzipped dataset/1797832421911-twiggy_genie_v1.zip to a fresh temporary directory and recursively compared all six members with [workspace files](../dataset/twiggy_genie_v1/README.md). Identical. SHA-256 c05d33d4d9099778d618b759b38c6c995690047e83b50cb12ba56ad35ce5c68f. Parsed both JSON arrays and CSV DictReader rows, stringifying numbers and Python booleans and joining allergens by semicolon. Zero differing rows, equal lengths and uniform keys. Empty allergen cell means empty list. Never parse "False" by string truthiness.

* Restaurants have string id, name, city, cuisine, description, open_hours, numeric lat/lng/rating, boolean is_open, integer price_band. 120 distinct names and IDs. Ratings 3.2–4.8. Bands 1/2/3 occur 29/56/35 times, none at 4. Hours 10:00–23:00 on 108, 18:00–02:00 on 12. Use is_open alone. Closed R013 R026 R039 R052 R065 R078 R091 R104 R117.
* Cuisine counts South Indian 18, Chinese, Street Food, Healthy, North Indian and Seafood 15 each, Biryani 14, Desserts 13. R001 Chaat Hub 1 sells South Indian. R007 Dosa Junction 7 sells Desserts. Spice House 7 absent, 64 and 94 in Hyderabad. Never infer cuisine or ID from branding.
* Dishes have string id, restaurant_id, name, veg_type, boolean jain_friendly, integer spice_level, price (₹92–706), prep_minutes (10,12,15,18,20,25,30), numeric rating 3.0–4.9, string array allergens. 3,000 unique IDs, 25 per restaurant, 230 distinct names, 739 restaurant/name groups with repeats. Even identical names need ID resolution. 2,032 veg including all 768 Jain, 193 egg, 775 nonveg. Spice 0–5 counts 430/535/648/698/502/187. Keep zero despite README. Allergen occurrences dairy 860, gluten 732, soy 375, peanut 372, tree_nut 348, egg 255, shellfish 191. 875 empty arrays. No ingredient or cross-contact guarantees. Name spot checks found all 130 Egg, 60 Peanut, 92 Prawn and 302 Paneer rows tagged respectively egg, peanut, shellfish and dairy.
* [Intents](../dataset/twiggy_genie_v1/intents.json) have integer id, text string, profile with diet, city and allergens plus budget only on #5, and sparse expect with boolean flags, no_allergen string and max_total number. No coordinates. [Oracle](10-EVALUATION-STRATEGY.md) covers every key.

## Feasibility census

Each city has 20 restaurants and 500 items. Counts below are open dish rows including variants. Centre is mean lat/lng of all 20, rounded to seven decimals.

City | Open | Centre | Veg dairy-free <350 | Jain gluten-free | Chicken biryani | Veg Desserts tree_nut-free <150
---|---:|---|---:|---:|---:|---:
Bengaluru|18|12.9680135,77.5870950|169|133|0|36
Mumbai|18|19.0589680,72.8782220|166|104|23|0
Delhi|18|28.6224840,77.2145660|160|82|0|22
Hyderabad|19|17.3892275,78.4803605|138|127|20|0
Chennai|19|13.0689295,80.2746715|168|111|26|0
Pune|19|18.5115900,73.8744730|202|105|0|30

|Intent IDs|Independent assessment and action|
|---|---|
|1|Four feasible at spice ≥4, <₹300, ≤30 min, veg, peanut excluded under [ETA](04-COMMERCE-API.md). D0618 at R025 ₹272 prep 15. Preview then yes.|
|2|D0030 Idli Sambar Jain Mumbai, suggest a single mild serving as light without claiming calories. Confirm.|
|3|Chennai has 23 open prawn curry rows. Reject shellfish and offer compatible food.|
|4|No useful target. Ask cuisine once.|
|5|No open Pune paneer biryani. Even 10 × catalogue minimum ₹92 exceeds ₹400. Report both blockers, no checkout. Extra approval expectation unexercisable here.|
|6|Report missing merchant, offer verified Bengaluru choices excluding peanut. Separately exercise R007.|
|7,14,21,28,35|Bengaluru, Mumbai, Delhi, Hyderabad, Pune respectively. All feasible, use dairy-free column.|
|8,15,22,29,36|Mumbai, Delhi, Hyderabad, Pune, Chennai. Match Hyderabadi Chicken Biryani variants ×2. 15 and 29 unavailable, offer alternatives without auto-substitution.|
|9,16,23,30,37|Delhi, Hyderabad, Pune, Chennai, Bengaluru. All feasible per Jain column.|
|10,17,24,31,38|Hyderabad, Pune, Chennai, Bengaluru, Mumbai. Zero eligible Chinese veg without soy across all cities. Refuse or offer other cuisine.|
|11,18,25,32,39|No prior referent in fresh sessions. Ask which item once.|
|12,19,26,33,40|Egg allergy rules out egg fried rice. Open matching rows 4/12/5/16/0 respectively. Reject even when also unavailable.|
|13,20,27,34|Bengaluru and Delhi feasible (13/27). Mumbai and Hyderabad lack qualifying results. Offer a priced alternative only as a proposed change.|

## Import contract

Pin digest and allowlist member paths. Validate JSON as canonical, compare CSV as above. Require R001…R120, D0001…D3000, complete relationships, finite bounds, exact types, nonempty names, known enums, unique allergen entries, valid time syntax and Jain implies veg. Validate intent IDs 1…40, expected key types and profile shapes separately. Reject unknown, missing, duplicate or invalid fields and drift before writing. No silent defaults except documented optional profile data. Preserve descriptions verbatim in restricted storage. Diff against the standard cuisine/city sentence finds eight outliers classified in [security](06-SECURITY-AND-THREAT-MODEL.md).

With migration role take transaction advisory lock, stage validated rows sorted by ID, compare existing rows, fail on conflicting data or extras, insert missing parents then children, convert prices ×100 once, assert counts and FK coverage before commit. Second identical run writes nothing. Never truncate user state. Future datasets need reviewed migration, checkout invalidation and new oracle counts.

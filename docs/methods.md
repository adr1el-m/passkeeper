# Field notes and methods

[Back to Passkeeper](../README.md)

## Taguig station

Start with the station view. Compare the day, night and partial images, open the full scan, then inspect the last 40 recorded attempts. Amber bars denote unpublished runs. Select **Find a high-yield pass** for a live Taguig plan. The model receives aggregate history for candidate tracks. Raw samples, exact antenna coordinates, Pi configuration and access credentials are outside the package.

### What runs automatically

The Sprite reads the public [ORBIT](https://orbit.adrielmagalona.com/) station, archive and orbital feeds on startup, every 15 minutes while running, and on station requests with a one-minute cache. A sleeping Sprite resumes on access. It saves new capture diagnostics, recalculates expected frame counts and writes a rolling calendar to its own disk. The Calendar button downloads a snapshot. It does not update previously imported files.

The existing Raspberry Pi queue independently controls the SDR and continues to record all qualifying passes even when the Sprite sleeps. Passkeeper mirrors its planning rules without sending hardware commands. The forecast is not a receipt or an armed-state indicator. The receiver badge uses only telemetry sampled in the last 150 seconds. The queue uses Meteor M2-3 and M2-4, 10° crossings, a 30° minimum peak, 30 seconds of padding at each end and merged overlaps for a single 137.5 MHz wideband recording. Forecasts use the five-day station element policy and stop at the existing April 1, 2027 Manila cutoff. When orbital coverage runs out, local SGP4 predictions use approximate city coordinates and fresh elements. Individual interactive plans use the stricter four-day limit and the selected skyline. Small time differences are expected.

### Learning from real attempts

The December 31 snapshot contains 128 eligible single-satellite receipts from November 16 onward. Of those, 118 produced published images, three had frames without publication, four had no identified images, two skipped dark channels and one had no lock. A clock-invalid recording and unrecorded vacation windows are excluded. Published frame counts use the archive product when available. Other runs use the largest individual decoder frame count, never the sum across retries.

For each eligible forecast, average the 12 nearest earlier peak elevations on the same spacecraft, with at least five examples. Use actual available frames, including zeroes, and report publication counts separately. The highest mean gets priority for operator attention. Priority never cancels other captures. Walk-forward evaluation starts after 24 attempts. On 104 later records, mean absolute error was 858 frames versus 1,085 for the earlier same-satellite average. This is descriptive historical evidence, not a guarantee of reception, geographic accuracy, image quality or future improvement.

The public diagnostics feed is finite. Missed records during long outages may require a local reimport. To regenerate the initial snapshot run `python3 import-station.py "/path/to/WNI project"` with the directory containing data and software. The importer is read-only on the source tree. The included regression tests are pinned to the original snapshot.

### Evidence

The antenna, mast, open enclosure, signal and decoded products are existing Team Magalona ORBIT assets, separate from the new Hack-mas agent. The day image is December 8, 2026 at 06:39:47 UTC. The night image is December 9 at 18:49:15 UTC. The partial image is December 31 at 01:42:11 UTC. The November 15 signal is stereo I/Q from 137.9 MHz played at one-fifth speed. The waterfall covers the same excerpt. The decoded strip belongs to that reception, with no asserted sample-to-row alignment. These are historical products, not a live stream. The original station hardware and media predate the hackathon.

## Plan around an obstruction

In My skyline, tap compass sectors where a structure blocks the first 40° above the horizon. Each spans 45° of azimuth. This is an approximate user-defined mask, not a survey. Selections stay in this browser per station. Unmarked sectors keep the 10° threshold. The agent finds the longest uninterrupted segment of at least two minutes per orbit and moves the alarm with it. Drag the timeline to inspect the bearing and elevation at ten-second intervals.

An optional operator note such as “Prefer mornings before class” guides the model in live mode. Preferences are soft and local fallback ignores them. Check the chosen start time. Verify the browser audit line before saving the report or calendar file. It checks the digest and reminder before offering both downloads.

Live data comes from [CelesTrak GP](https://celestrak.org/NORAD/documentation/gp-data-formats.php) and [SatNOGS](https://db.satnogs.org/api/schema/docs/), with an ISS-only fallback to Where the ISS At. If Meteor M2-4 lacks fresh elements, all three Meteor presets announce the switch to [Meteor M2-3](https://db.satnogs.org/satellite/57166/). Its bundled SatNOGS record from December 30, 2026 is subject to the same four-day limit and expires January 3 UTC. The chart, alarm and report identify the satellite actually used. Cache refresh is attempted after three hours. The service rejects elements more than four days from now. The observer uses city-level coordinates and zero altitude. Times display in Philippine time for every station. The alarm uses UTC. The search samples every ten seconds, excludes live starts less than six minutes away to leave time for the five-minute reminder and requires two minutes above the mask. Pass geometry does not guarantee a working transmitter, reception or optical visibility.

The gateway is discovered using [Sprites 2 connector discovery](https://docs.fly.io/sprites/sprites-2/connectors). The model receives candidate windows in Philippine time, durations, time lost to obstructions, entrance and exit bearings, peaks, the goal and the optional operator note. Keep private details out of notes. The returned index must exist. The app generates a factual comparison locally from the selected track. The model can return an index only. The agent allows up to three attempts within a 24.5-second model budget. The model cannot run shell commands or change times. A missing or failed connector produces an explicitly labeled local plan and fails live verification. Ranking quality is a model decision. Local ranking uses historical frame estimates, peak elevation, duration or the first peak reaching 25°, depending on the preset.

The inspector counts suspicious variable names and recognizable token prefixes in the server process only. False positives and missed secrets are possible. It cannot certify the entire VM. Report hashes check file consistency, not identity. Anyone with service access and a report URL can download that report. Completed runs trigger cleanup of run directories older than 24 hours.

Archive sources are [SatNOGS Meteor M2-4](https://db.satnogs.org/satellite/59051/) and [ISS elements](https://orbit.ing-now.com/tle.php?id=1998-067A). Each replay starts at the embedded element epoch. Historical results never produce calendar reminders.

## Reproduce the figures

From the repository root, run `node docs/plot.mjs` to regenerate the historical sky plot. Run `node build-replay.js` to rebuild the standalone viewer. Run `npm test` to check the walk-forward evaluation, replay routes, alarms, data exclusions and static file boundaries.

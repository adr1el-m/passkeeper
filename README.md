![Passkeeper. A replay of Meteor M2-4 over Taguig, with an 83.1° peak and 10 minutes 40 seconds of clear sky.](docs/track.svg)

# Passkeeper

**Which satellite pass is worth waking up for?** I have a V-dipole on my roof in Taguig and classes in the morning. A high pass can still disappear behind a building or leave me with a few broken lines of weather imagery.

Passkeeper runs on a [Fly.io Sprite](https://fly.io/sprites/). It calculates upcoming passes, cuts out the parts my antenna cannot see, and uses my station’s recording history to estimate how many frames I might get. OpenRouter picks a window around my schedule through a Sprites Connector. The Sprite writes a verifiable track report and a calendar event with a five-minute warning.

**[Download the offline replay](https://raw.githubusercontent.com/adr1el-m/passkeeper/main/Replay.html)** · [Station archive](https://orbit.adrielmagalona.com/) · [Run on Fly](#run-on-a-sprite) · [Methods and limitations](docs/methods.md)

## Three receptions from the same roof

| Daylight · Dec 8 | Night · Dec 10 | Partial · Dec 31 |
|:---:|:---:|:---:|
| [![Meteor M2-4 false-color image](public/station/day.webp)](public/station/day.webp) | [![Meteor M2-4 infrared image](public/station/night.webp)](public/station/night.webp) | [![Meteor M2-3 partial reception](public/station/dec31.webp)](public/station/dec31.webp) |
| 5,350 unique frames | 5,398 unique frames | 1,274 unique frames |

These are decoded December 2026 captures in Philippine time. The gaps are real. [Listen to a recorded signal](public/station/signal-example.mp3) from a separate November pass at one-fifth speed. Start with low volume.

## Try it in 45 seconds

1. In **Taguig station**, choose **Partial**, then inspect an amber bar in the capture history. A recording can contain frames even when no image was published.
2. Choose **Find a high-yield pass**. Follow the orbit source, historical matches, gateway response and report check in the execution log.
3. Open **Why this pass?** to compare the selected track with the alternatives. The Cut column shows seconds excluded by the skyline. Drag the slider to see the antenna bearing.
4. Enter a preference such as *before my 10 AM class*. Run the preset again. Check the selected start, then choose **Add alarm**.

The offline [Replay.html](Replay.html) runs directly in a browser after download. Choose **Longest window** with Taguig selected and all sectors clear to reproduce the header plot. Replay uses historical elements and approximate orbit calculations. Live predictions, AI selection and alarms require the service.

## How it works

```mermaid
flowchart TD
    A[Operator and skyline] --> B
    O[Orbit elements] --> B
    subgraph S[Fly.io Sprite]
      B[SGP4 pass search] --> C[Continuous clear windows]
      D[Capture history] --> C
      C --> E[Candidate list]
      V[Validate returned index] --> F[Track report and calendar]
    end
    E -->|Windows and preference| G[Sprites Connector]
    G -->|Authenticated request| M[OpenRouter]
    M -->|Selected index via gateway| V
    F -->|SHA-256 check| U[Browser]
```

The model can choose an existing candidate. With an empty operator note, the Sprite checks the answer against the preset objective. A note allows a different choice. Check the time against your request before importing an alarm. It cannot issue shell commands, invent orbital timing or operate the receiver. When the provider is unavailable, the agent labels the local ranking and the live verification command fails. The inspector checks the service process for suspicious variable names and common credential prefixes. It cannot certify the entire VM.

## The receiver

| Rooftop mast | Horizontal V-dipole | Receiver enclosure |
|:---:|:---:|:---:|
| ![Mast in Taguig](public/station/mast.webp) | ![V-dipole and support brace](public/station/dipole.webp) | ![Pi 5 and RTL-SDR Blog V3](public/station/box-open.webp) |
| Approx. 6.5 m | Two 53.4 cm elements | Raspberry Pi 5 · RTL-SDR V3 |

```mermaid
flowchart LR
    A[Antenna] --> R[RTL-SDR]
    R --> P[Pi recording queue]
    P --> D[SSD and decoder]
    D --> O[ORBIT archive]
    O -->|Read only| S[Passkeeper]
```

The Pi records autonomously, even while the Sprite sleeps. Passkeeper reads the public ORBIT feeds, forecasts the next recording groups and prioritizes operator attention. The calendar is a prediction. Only recent receiver telemetry indicates active recording.

## Does the history help?

The starting dataset contains **128 attempts**, including 118 published captures. For each test pass, the estimator used earlier observations from the same spacecraft. It averaged frame counts at the 12 closest peak elevations.

| Prediction method | Mean absolute error over 104 later captures |
|---|---:|
| Same satellite, all earlier attempts | 1,085 frames |
| Same satellite, nearby peak elevations | **858 frames** |

That is **20.9% lower historical error**. Frame counts measure decoder output. They do not measure image quality or guarantee future results. The [test suite](checks.test.js) reproduces the comparison from [observations.json](observations.json).

## Run on a Sprite

Use Node.js 22.18+ or 24 LTS, npm, Bash and a Fly organization with Sprites 2 enabled.

```bash
git clone https://github.com/adr1el-m/passkeeper.git
cd passkeeper
npm test
bash Deploy.command
```

The launcher asks for your Fly organization slug, installs the Fly CLI if missing, signs you in and creates a private Sprite named **passkeeper**. If prompted, add OpenRouter in your organization’s **Sprites → Connectors** dashboard. Enter a dedicated limited key there and restrict the access rule to the intended Sprite. A name prefix also matches other Sprites beginning with that prefix. Never put the key in this project or the VM.

The offline test suite checks all 256 combinations of eight blocked directions at five stations for three replay missions. It also sends 1,000 static requests through Node’s HTTP parser and checks that the planner accepts one overlapping job at a time, then recovers. These tests run in memory and never load the live provider.

The launcher registers port 8080, prints the private URL and checks all four presets. It requests `openrouter/free` and can retry with `particle-ai/particle-1:free`. Availability and rate limits vary. Run `npm run verify` inside the running Sprite to repeat the checks.

### Local development

```bash
npm install --ignore-scripts
npm start
```

Open [localhost:8080](http://localhost:8080). Use a trusted network since the server binds all interfaces. Without a Sprite grant the planner defaults to replay. Tests run offline with Node and either `shasum` or `sha256sum`.

## Project notes

Built by [Adriel Magalona](https://github.com/adr1el-m) for [Fly.io Hack-mas 2026](https://fly.io/hackmas/). The station, footage and reception records come from Team Magalona’s earlier ORBIT work. The agent, planner, Sprite integration and replay are the hackathon project. [Evidence, data sources and reproduction notes](docs/methods.md).

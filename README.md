# Sezhil 2.0

[Image scan](image.html) runs a tomato leaf classifier locally in the browser. The existing [fertigation dashboard](frontend/index.html) links to it. Its other sensor and irrigation functions still need their original data source. The image scanner operates independently.

**Experimental.** The model can mistake another species for a tomato and miss disease. Use close-ups of one plant and confirm suspected disease with an agronomist. The field sample fell short of the 90% goal. Do not automate treatment based on these readings.

## Scan a plant

Open the hosted `image.html` in a modern WebAssembly and WebGL capable browser. Choose a photo or select **Scan with camera** and then **Capture & scan**. Allow camera access when requested. The camera requires a secure context, usually HTTPS or localhost. No package installation is needed for a browser scan.

After screening, enter a plant ID such as `B2V3P11` for bed 2, vertical 3, plant 11. To refine a scan, discard the first result, drag over the desired plant and press **Scan selected area**. If the plant is tiny, move closer. Enlarging a few pixels cannot recover leaf detail. The single-plant assumption matters in mixed scenes.

History retains up to 500 results in this browser profile. Export CSV before clearing site data. Browser storage on a shared device is visible to other users of that profile. Photos remain in memory for preview and rescanning. Clear the photo or leave the page to release it.

## Raspberry Pi 4 and Camera Module 3

Use Raspberry Pi OS with a desktop, Chromium, Python 3 and the working [rpicam-still tool](https://www.raspberrypi.com/documentation/computers/camera_software.html). The supplied adapter uses only the Python standard library. It binds to loopback, serves static scanner assets and passes JPEG bytes from the camera to the browser in memory. It does not expose a network service to the farm. No model compilation, Python ML library or remote inference is needed.

From the extracted project folder, run

```sh
python3 pi.py --plants B1V1P1
```

For two fixed plant positions occupying the left and right halves, use

```sh
python3 pi.py --plants 'B1V1P1:0,0,0.5,1;B1V1P2:0.5,0,0.5,1'
```

Each rectangle gives left, top, width and height as fractions of the 4608 × 2592 frame. Use distinct IDs and non-overlapping regions. Recalibrate if the camera moves. IDs follow this map and cannot be inferred from appearance. **Scan now** uses the same map. Keep a single dashboard tab open in the foreground and disable sleep during monitoring. It scans on startup and every five minutes while active. Suspended tabs and sleeping devices interrupt scheduling. The adapter reports a camera error if capture fails. Automatic frames are released after processing. Keep the camera close enough for individual leaf details. At least 128 pixels on the shorter side of a region are required, and 400 pixels enables additional overlapping crops.

For a local desktop preview without Pi hardware, run `python pi.py` without arguments. Open the displayed localhost URL if the default browser does not open. To build a separate self-contained HTML file for manual scanning, run `python portable.py ../image.html`. The modular repository page requires HTTP serving. Offline file support, camera and persistence vary by browser.

## Firebase Realtime Database

Local scanning works without a Firebase account. To enable optional sync on a new Firebase project, use the [Firebase console](https://console.firebase.google.com/).

1. Create a project, register a web app and create a **Realtime Database** in locked mode. Copy the database root URL and web key locally. Avoid committing credentials or service account files.
2. Enable Email/Password in Authentication. Create a dedicated operator account and copy its UID. In the database console set `operators/<uid>` to the boolean `true`. Only a project administrator should manage this list.
3. Publish [database.rules.json](database.rules.json) in the Rules editor for this new database. It denies access by default, limits authorized accounts to their own scans and rejects unrecognized fields. Do not replace unrelated rules in an existing database.
4. Select **Connect Firebase** on the trusted deployment or local Pi page. Enter your database URL, Firebase web key and operator login. Only new scans sync. Connection state is held in memory until disconnect or reload. The initial automatic scan may run before login. Failed uploads appear with a retry control while signed in. Check `scans/<uid>/<plantId>-<epochMillis>` in the console after a successful scan.

[Firebase web keys identify the project](https://firebase.google.com/docs/projects/api-keys). The web key is visible to the operator and browser. Use API restrictions and keep private keys off clients. Database rules provide authorization. The uploader sends structured results only. Authentication requests go to Firebase Auth. No image, filename, image link, location or image metadata is in the scan payload.

## Model and limits

The 2,782,240-byte TensorFlow Lite model uses quantized weights, a frozen ImageNet MobileNetV2 feature extractor and a new classifier trained off-device on 3,767 internet images. The browser uses the MediaPipe Tasks Vision CPU delegate and processes one crop at a time. [Metrics](metrics.json) are for the exported classifier, before the dashboard's quality checks and voting. Rows are true labels and columns are predictions.

| Evaluation set | Correct | Accuracy | Other crops accepted as tomato at ≥0.90 confidence |
| --- | ---: | ---: | ---: |
| PlantVillage subset | 533 / 579 | 92.1% | 2 / 149 |
| PlantDoc subset | 134 / 190 | 70.5% | 3 / 134 |

On PlantDoc, 118 of the 134 correct results were other crops rejected correctly. Only 16 of 56 tomato images got the right class. Among 20 tomato predictions above the threshold, 9 had the right class. Confidence does not guarantee accuracy. These are image-level splits and may include similar leaves. Neither set measures accuracy on this farm.

Indices 0–9 cover bacterial spot, early blight, late blight, leaf mold, Septoria leaf spot, two-spotted spider mites, target spot, yellow leaf curl virus, mosaic virus and healthy appearance. Index 10 is other crops. The UI rejects weak results, uses −1 when symptom votes disagree, and shows signs to check for each supported condition. Novel diseases may be missed.

Counts use visible connected color regions and geometric heuristics. Leaves may merge or split. Flowers and buds can be confused with highlights or small leaves. Tomatoes means red fruit candidates, while fruits includes green candidates. Stage follows the most advanced visible structure. Pigmentation estimates green share among green, yellow and brown pixels. The health index uses that share and an uncalibrated 35% discount for suspected symptoms. It is omitted when votes disagree. These measures have no validated accuracy. Collect independent farm labels across beds, lighting, distances, diseases and look-alike crops before operational use. Evaluate species precision and recall, per-disease recall, count error and stage accuracy by held-out bed and date. Validate health and pigmentation against defined references.

## Development

Run `node --test test.mjs` with Node 24 and `python -m unittest test_pi` for filtering, upload and camera adapter tests. These use mocked Firebase and camera responses. Validate a real capture and database write separately. To deploy on GitHub Pages, publish the root of the main branch. Check both the home page and `/Sezhil-2.0/image.html`, then test a real scan. The static host needs to serve ES modules and WebAssembly with their regular MIME types.

Training is optional. On a separate workstation with TensorFlow 2.21, NumPy, FlatBuffers, Pillow and requests, run the three scripts in order from a new scratch directory. Run `training/fetch.py`, `training/field.py` and `training/train.py` using their paths from that directory. They fetch [PlantVillage](https://github.com/spMohanty/PlantVillage-Dataset) and [PlantDoc](https://github.com/pratikkayal/PlantDoc-Dataset), download ImageNet weights as needed, and write `leaf.tflite` and `metrics.json` to the scratch directory. The scripts depend on network availability, GitHub API limits and current dataset contents. Review counts and validation before replacing the bundled files. No training photographs are distributed.

The vision runtime files come from [@mediapipe/tasks-vision 0.10.22-rc.20250304](https://www.npmjs.com/package/@mediapipe/tasks-vision/v/0.10.22-rc.20250304) under the [Apache License 2.0](MediaPipe-LICENSE.txt). Dataset owners retain rights to their respective images.

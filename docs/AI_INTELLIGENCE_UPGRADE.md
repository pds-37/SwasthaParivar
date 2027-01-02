# AI intelligence upgrade

The record assistant retrieves dated vital readings and saved report summaries for an authorized profile. Personal trend signals compare the latest reading against the previous 30 days. The evaluation view is restricted to national administrators.

## Local setup

1. Install the existing backend and frontend dependencies with `npm ci` in their respective project directories.
2. Install the Python dependencies with `python -m pip install -r requirements.txt` in `swastha-ml-engine`.
3. Configure the existing backend database, JWT, CORS and Gemini settings. Set `ML_SERVICE_URL` to the ML service address and set the same strong random `AI_INTERNAL_TOKEN` in the backend and ML service environments. Keep the token secret.
4. Start the ML service from `swastha-ml-engine` with `python -m uvicorn app.main:app --host 127.0.0.1 --port 8000`. Start the backend with `npm run dev` and the frontend with `npm run dev` in their own directories.
5. Sign in, grant AI processing consent in the existing settings, and open Health Monitor. Select a profile and choose Analyze trends or Ask about saved records. National administrators can open the evaluation dashboard from the record assistant.

For separate hosts, use a private network and encrypted transport. The new ML endpoints reject requests without the shared token. Do not expose the ML service publicly. The assistant sends selected excerpts to the configured Gemini provider after consent. Review provider terms, retention, access controls and consent for each person before processing real health data.

## Verification

From `swastha-ml-engine` run

```text
python -m unittest discover -s tests -p test_intelligence.py
python scripts/evaluate_intelligence.py
```

From the backend directory run

```text
node --test tests/intelligence.test.js
node scripts/evaluate-citations.js
npm test
```

The full backend suite requires the usual test environment settings. From the frontend directory run `npm run build`.

Run the Python evaluation before the citation script to regenerate `data/ai-evaluation.json` in the backend. The dashboard reads this saved report and shows up to 1,000 recent service events over seven days. Events contain operation, outcome, duration and the generation model name when available.

## Family AI chat benchmark

The Family AI chat benchmark uses only synthetic conversations. It covers supported answers, follow-up questions, missing information, urgent routing and profile permissions. The backend test command runs the offline cases on each pull request to main. The cases exercise the chat stream handler with synthetic profiles and provider calls disabled.

From the backend directory, generate a dashboard report with either command.

```text
npm run evaluate:chat
npm run evaluate:chat -- --live
```

The live run needs `CHAT_EVAL_GEMINI_API_KEY` and two distinct Gemini model IDs in `CHAT_EVAL_ANSWER_MODEL` and `CHAT_EVAL_JUDGE_MODEL`. Set them in the shell or load a local environment file with Node's `--env-file` option. Keep the key out of Git. The CLI takes its questions and profiles from checked-in fixtures and makes a bounded set of provider calls. The offline command leaves the last live results intact.

The dashboard reads `data/family-chat-evaluation.json`. Publish that generated report alongside the backend to update a deployed dashboard. It includes the dataset version, code revision and run time. The live section shows how many replies were scored, whether their claims were supported, whether answerable questions were answered, and whether the assistant handled missing evidence. Provider failures and built-in fallbacks are reported separately. If available, Gemini's reported model versions appear in the report, alongside the configured model IDs. Changes are shown when the previous run has matching cases and versions, all cases were scored, and both runs matched the calibration labels.

The second model grades each reply using the evidence given to chat and the case requirements. Fixed reference labels test whether the judge notices a mismatched day or unit and distinguishes a useful clarification from an unnecessary refusal. Review calibration disagreements and flagged claims before relying on the results. Live scores support release review. They represent this synthetic benchmark and do not establish clinical accuracy.

## Scope and limitations

Retrieval uses local TF-IDF and latent semantic analysis with keyword matching. It requires no downloaded embedding model. It ranks at most 200 dated sources and uses up to five for generation. Only stored summaries and structured readings are included. Raw PDF extraction and general medical advice are outside this release.

The synthetic evaluation measures retrieval recall, timing, anomaly classification, citation ID validation and a narrow numeric support check. It does not measure clinical accuracy or full factual grounding. Numeric checks cannot detect all unsupported statements. Trend signals use a rolling median and median absolute deviation. Isolation Forest is reported when at least 20 prior readings are available. Fewer than eight prior readings produces an insufficient-history result. Signals are informational and require clinical interpretation.

The current evaluation uses small synthetic datasets, including deliberately large spikes. Results cannot establish real-world performance. Before a public healthcare launch, obtain privacy and security review, test with representative consented data, evaluate generated answers with expert-reviewed cases and verify deployment and access isolation end to end.

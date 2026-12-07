# Grounded chatbot

A private document-based AI chatbot with a knowledge library, source citations, and a human-reviewed accuracy lab.

## Start on this computer

Run `Start-Chatbot.ps1` in PowerShell from this folder. Open http://127.0.0.1:5173/. Keep the process running while using the app; Ctrl+C stops it.

The API key was securely saved to `.env.local`, which is ignored by Git. Never share that file. The app sends requests from the server; it does not put the key in browser code.

## Current status

- Production build and TypeScript check passed.
- Eleven automated tests passed (retrieval, validation, missing knowledge, API request grounding, citation IDs, and billing errors).
- Browser checks passed for example loading, document creation/deletion, persistence, navigation, and chat error handling.
- A real OpenAI API request returned `billing_not_active`. No successful model answers or model accuracy score have been measured.
- This is currently a local app. A private Sites project is registered, but production publication and its secret configuration remain unfinished.

Activate API billing at https://platform.openai.com/settings/organization/billing. ChatGPT subscriptions and API billing are separate. The model is configurable using OPENAI_MODEL; the current default is gpt-6.2-sol. gpt-6-luna is an alternative for simple starter experiments. Model access must be verified after billing is active.

## Use

1. Open Knowledge. Paste trusted text or upload TXT/Markdown files. PDF import is not implemented.
2. Ask questions in Chat. Expand retrieved excerpts and check the numbered citations.
3. In Accuracy lab, add representative questions and expected answers. Include questions whose answers are absent from the documents.
4. Run the suite, manually review each answer, mark Pass or Needs improvement, and export results.
5. Improve incomplete or conflicting source documents, then rerun a separate held-out test set. Do not use the same examples to both tune and claim general accuracy.

Documents and test definitions persist in this browser only. Save chat stores up to 10 conversations locally; saved chats can be reopened or deleted. Export chats and evaluation results for longer-term backup. Knowledge and test-suite JSON files can be imported; imports merge and skip exact duplicates already present. Document editing and full-text search are available. Test knowledge search shows retrieved excerpts without an API call.

## Accuracy approach and limitations

This version retrieves source excerpts and prompts a pretrained model to answer only from those excerpts. It does not train or fine-tune model weights. No custom training data was supplied. An accuracy guarantee would be misleading.

Small libraries are sent in full (up to eight excerpts). Larger libraries use lexical ranking with overlapping chunks. Retrieval may miss paraphrases or facts; future improvements can add semantic embeddings and reranking. Prompt-injection resistance is instructed but not guaranteed. Citation validation verifies source IDs, not whether the cited excerpt supports every claim. Human review remains necessary.

Limits: 20 documents, 80,000 characters each, 200,000 characters total; 4,000-character questions. No cross-device sync or multi-user deployment is implemented. Hosted routes require the Sites authenticated-user header. Keep any hosted deployment owner-private until access control and cost limits have been designed for additional users.

## Checks

- `node --test tests/*.test.mjs`
- `node node_modules/typescript/bin/tsc --noEmit`
- `npm run build`
- After billing is active: `node --env-file=.env.local scripts/evaluate-live.mjs`

The live evaluation writes evaluation-results.json and requires human review; it does not label model output as correct automatically.

## Runtime

The starter requires Node >=22.13. A compatible Node binary is installed locally under node_modules/node/bin/node.exe on this machine. On a new computer, install a current compatible Node release, run npm install --include=optional, and configure an ignored .env.local securely.

The OpenAI integration uses the Responses API: https://developers.openai.com/api/reference/resources/responses/methods/create

## New features

- Edit source documents in place and search titles/content.
- Import exported knowledge JSON and test-suite JSON with size/schema validation.
- Save, reload, delete, and export conversations; copy individual answers.
- Preview source retrieval without API billing. This is a search result, not an AI answer.
- More robust lexical retrieval: Unicode normalization, English plural normalization, precomputed term frequencies, and library-relative length normalization.
- Evaluation review coverage distinguishes reviewed answers from all generated answers.

No new model training was performed: a subject and trusted training data are still needed. Existing fictional shop examples are demonstration data only. The latest live API check returned billing_not_active; no further live model requests were made during this feature update.

# BERT Completeness Artifacts

This directory stores runtime artifacts for the BERT requirements completeness module.

## Directory layout

```
artifacts/bert_completeness/
├── README.md                        ← this file
├── model_metadata.json              ← updated by train_filter.py
├── glove.6B.50d.txt                 ← GloVe 50d vectors (download via download_model.py)
├── classifier_*.joblib              ← trained relevance classifier artifacts
└── corpora/
    ├── ecommerce.json               ← domain corpus: list of text documents
    ├── saas.json
    ├── mobile.json
    └── ...
```

## Setup

### 1. Download BERT checkpoint and GloVe vectors

```bash
cd backend
python scripts/bert_completeness/download_model.py
```

This downloads:
- `bert-base-cased` from Hugging Face (into the HF cache, or `BERT_MODEL_CACHE_DIR`)
- `glove.6B.50d.txt` into this directory (~822 MB download)

### 2. Install a spaCy English model

```bash
python -m spacy download en_core_web_sm
# or for better accuracy:
python -m spacy download en_core_web_md
```

### 3. Prepare a domain corpus (optional but recommended)

Domain corpora enable features F11, F12, F13 and improve classifier accuracy.

Place a `.json` file (list of document strings) or `.txt` file (one document per line)
in `corpora/<domain>.json`.  Supported domain names:

- `ecommerce`, `saas`, `mobile`, `ai_ml`, `cybersecurity`, `data_analytics`, `enterprise`, `web_application`, `general_software`

Alternatively, use the WikiDoMiner adapter in `corpus_provider.py` to fetch Wikipedia
articles offline:

```python
from ai_engine.app.bert_completeness.corpus.corpus_provider import fetch_wikipedia_corpus
fetch_wikipedia_corpus(
    "ecommerce",
    search_terms=["e-commerce", "online shopping", "shopping cart"],
    output_path="artifacts/bert_completeness/corpora/ecommerce.json",
)
```

### 4. Prepare the training dataset

```bash
python scripts/bert_completeness/prepare_dataset.py \
    --input   data/requirements.csv \
    --output  data/feature_matrix.csv \
    --domain  ecommerce
```

Input CSV format: `req_id`, `requirement_text`, `withheld_terms` (comma-separated).

### 5. Train the classifier

```bash
python scripts/bert_completeness/train_filter.py \
    --dataset data/feature_matrix.csv \
    --model   RandomForest \
    --mode    balanced
```

The artifact is saved here and `model_metadata.json` is updated.

### 6. Enable the module

In `backend/.env`:

```
BERT_COMPLETENESS_ENABLED=true
BERT_FILTER_MODE=balanced
```

## Important notes

- BERT candidates are **potential gap suggestions**, not confirmed requirements.
- Do not commit large model artifacts or training datasets to this repository.
- Add `*.joblib`, `glove.6B.*`, and `corpora/*.json` to `.gitignore` as appropriate.
- Classifier artifacts include their feature schema version; retrain when
  `feature_schema.py` changes.

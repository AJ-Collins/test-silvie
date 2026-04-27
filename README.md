# SilvieGen — Generative Q&A Model for youwel.app

A from-scratch **Seq2Seq Transformer** that generates natural language answers
to investor and user questions about youwel.app and FairDataWork.org.

---

## Architecture

```
User Question
     │
     ▼
┌─────────────┐    ┌──────────────────────────────┐
│  Tokenizer  │───▶│   SilvieGen (Seq2Seq)        │
│ (word-level)│    │                              │
└─────────────┘    │  Encoder (3× Transformer)    │
                   │       │                      │
                   │       ▼  memory              │
                   │  Decoder (3× Transformer)    │
                   │       │                      │
                   │  Output head (tied weights)  │
                   └──────────────┬───────────────┘
                                  │  token by token
                                  ▼
                           Generated Answer
```

- **Encoder**: Processes the question
- **Decoder**: Auto-regressively generates the answer (token by token)
- **Sampling**: Top-k sampling with temperature for natural, varied responses
- **Weight tying**: Embedding and output projection share weights → better generalisation on small data

---

## Dataset

- **112 hand-crafted Q&A pairs** covering:
  - Funding & financial questions
  - Product features (Silvie, the 8 life areas)
  - Target market (active seniors in Europe)
  - Team & development
  - FairDataWork.org & AI ghost workers
  - General help

- **Augmentation** (×7 per training sample) → ~600+ training examples using:
  - Synonym replacement
  - Question rephrasing templates
  - Noise injection (typo robustness)
  - Casing variants
  - Conversational prefixes ("hey silvie, ...")

---

## Project Structure

```
silvie_gen/
├── data/
│   └── dataset.csv          ← 112 Q&A pairs
├── src/
│   ├── tokenizer.py         ← Word-level tokenizer with special tokens
│   ├── dataset.py           ← Seq2Seq dataset (teacher forcing)
│   ├── model.py             ← SilvieGen Transformer
│   ├── augmentation.py      ← Question augmentation strategies
│   └── predict.py           ← Inference & interactive CLI
├── saved_model/             ← Created after training
│   ├── model.pth
│   └── vocab.json
├── train.py                 ← Training script
├── requirements.txt
└── README.md
```

---

## Setup & Training

```bash
# 1. Install dependencies
pip install -r requirements.txt

# 2. Train the model
python train.py

# 3. Run inference (interactive)
python src/predict.py
```

---

## Training Details

| Parameter        | Value  |
|-----------------|--------|
| d_model          | 128    |
| Attention heads  | 4      |
| Transformer layers | 3   |
| Feed-forward dim | 256    |
| Dropout          | 0.15   |
| Batch size       | 8      |
| Max epochs       | 120    |
| Optimizer        | AdamW  |
| LR               | 5e-4   |
| Scheduler        | Cosine |
| Label smoothing  | 0.1    |
| Early stopping   | 20 epochs patience |

**Target accuracy**: ≥85% token-level accuracy on validation set.

---

## How It Differs from the Old Classifier

| Old System (SilvieNet)    | New System (SilvieGen)       |
|--------------------------|------------------------------|
| Classifies intent         | Generates full answer text   |
| Returns a label           | Returns a natural language sentence |
| Fixed predefined answers  | Dynamic, context-aware responses |
| LSTM classifier           | Seq2Seq Transformer          |
| Output: "funding"         | Output: "youwel.app is supported through..." |

---

## Example Outputs

```
Q: How are you funded?
A: youwel.app is supported through a combination of private investment
   and partnerships aligned with ethical AI principles.

Q: What can Silvie do?
A: Silvie can help you with eight key areas of daily life: your health,
   your loved ones, your desired activities, everyday difficulties,
   your home, security, your created values, and your next trip.

Q: Who are the AI ghost workers?
A: AI ghost workers are the approximately 30 million people worldwide
   who train AI models — often without social security or stable
   working conditions. FairDataWork.org works to change this.
```
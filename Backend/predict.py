import sys
import json
import joblib
import pandas as pd

# =========================
# LOAD MODEL FILES
# =========================
model = joblib.load("model.pkl")
le = joblib.load("label_encoder.pkl")
features = joblib.load("features.pkl")

# =========================
# SYMPTOM MAPPING
# =========================
SYMPTOM_MAP = {
    "fever": ["feeling ill"],
    "headache": ["headache"],
    "cough": ["cough"],
    "fatigue": ["feeling ill"],
    "nausea": ["nausea"],
    "sore throat": ["sore throat", "throat swelling"],
    "chest pain": ["sharp chest pain", "chest tightness"],
    "shortness of breath": ["shortness of breath", "breathing fast"],
    "muscle pain": ["muscle pain"],
    "dizziness": ["dizziness", "fainting"],
    "rash": ["skin swelling"],
    "joint pain": ["hip pain", "leg pain"],
    "vomiting": ["vomiting"],
    "diarrhea": ["diarrhea"],
    "loss of appetite": ["loss of appetite"]
}

# =========================
# INPUT
# =========================
if len(sys.argv) < 2:
    print(json.dumps({"error": "No symptoms provided"}))
    sys.exit()

try:
    input_symptoms = json.loads(sys.argv[1])
except:
    print(json.dumps({"error": "Invalid input"}))
    sys.exit()

# Normalize input
input_symptoms = [s.lower().strip() for s in input_symptoms]

# =========================
# MAP TO DATASET
# =========================
mapped = []

for s in input_symptoms:
    if s in SYMPTOM_MAP:
        mapped.extend(SYMPTOM_MAP[s])

# =========================
# CREATE INPUT VECTOR
# =========================
input_vector = [0] * len(features)

for s in mapped:
    if s in features:
        idx = features.index(s)
        input_vector[idx] = 1

# Add symptom_count feature
if "symptom_count" in features:
    input_vector[features.index("symptom_count")] = sum(input_vector)

# =========================
# DEBUG (OPTIONAL)
# =========================
print("INPUT:", input_symptoms, file=sys.stderr)
print("MAPPED:", mapped, file=sys.stderr)
print("VECTOR SUM:", sum(input_vector), file=sys.stderr)

# =========================
# HANDLE EMPTY CASE
# =========================
if sum(input_vector) == 0:
    print(json.dumps({
        "error": "No matching symptoms found",
        "received": input_symptoms
    }))
    sys.exit()

# =========================
# PREDICT
# =========================
input_df = pd.DataFrame([input_vector], columns=features)

probs = model.predict_proba(input_df)[0]

# 🔥 Improve weight (based on number of symptoms)
weight = sum(input_vector)
if weight > 0:
    probs = probs * (1 + (weight / 10))

# 🔥 Normalize probabilities
probs = probs / probs.sum()

# =========================
# GET TOP 3 (NO FILTERING)
# =========================
top_idx = probs.argsort()[-3:][::-1]

result = []

for i in top_idx:
    result.append({
        "name": le.classes_[i],
        "probability": round(float(probs[i]) * 100, 2)
    })

# =========================
# OUTPUT
# =========================
print(json.dumps(result))
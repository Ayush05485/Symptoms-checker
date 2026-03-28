import pandas as pd
import numpy as np
import joblib
import warnings

from sklearn.model_selection import train_test_split
from sklearn.ensemble import RandomForestClassifier
from sklearn.preprocessing import LabelEncoder
from sklearn.metrics import accuracy_score, classification_report

warnings.filterwarnings("ignore")

# =========================
# LOAD DATA
# =========================
df = pd.read_csv(r"C:\Users\DELL\Documents\Medilink assistant\Backend\Final_Augmented_dataset_Diseases_and_Symptoms.csv")

df.columns = df.columns.str.strip().str.lower()

TARGET = "diseases"

print("✅ Dataset loaded")

# =========================
# REMOVE RARE DISEASES
# =========================
min_samples = 50   # 🔥 increased

counts = df[TARGET].value_counts()
valid = counts[counts >= min_samples].index

df = df[df[TARGET].isin(valid)]

print("Remaining diseases:", len(valid))

# =========================
# FEATURES + LABEL
# =========================
X = df.drop(TARGET, axis=1)
y = df[TARGET]

# =========================
# FEATURE FILTERING
# =========================
threshold = 0.005   # 🔥 lower threshold

useful_cols = [col for col in X.columns if X[col].mean() > threshold]

X = X[useful_cols]

print("Features used:", len(useful_cols))

# =========================
# ADD SMART FEATURE
# =========================
X["symptom_count"] = X.sum(axis=1)

# =========================
# ENCODE LABEL
# =========================
le = LabelEncoder()
y_encoded = le.fit_transform(y)

# =========================
# SPLIT
# =========================
X_train, X_test, y_train, y_test = train_test_split(
    X, y_encoded,
    test_size=0.2,
    random_state=42,
    stratify=y_encoded
)

# =========================
# MODEL
# =========================
model = RandomForestClassifier(
    n_estimators=500,
    max_depth=20,
    min_samples_split=3,
    min_samples_leaf=2,
    max_features="sqrt",
    class_weight="balanced",
    random_state=42,
    n_jobs=-1
)

print("🚀 Training...")
model.fit(X_train, y_train)

# =========================
# EVALUATION
# =========================
y_pred = model.predict(X_test)

print("\nAccuracy:", round(accuracy_score(y_test, y_pred) * 100, 2), "%")
print("\nReport:\n", classification_report(y_test, y_pred))

# =========================
# SAVE
# =========================
joblib.dump(model, "model.pkl")
joblib.dump(le, "label_encoder.pkl")
joblib.dump(list(X.columns), "features.pkl")

print("\n✅ Model saved!")
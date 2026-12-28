"""Describe the separate decision tree in the original measurement units."""
def describe_tree(model, scaler, row):
    tree = model.tree_
    path = []
    for node in model.decision_path(row).indices:
        feature = tree.feature[node]
        if feature < 0:
            continue
        value = tree.threshold[node]
        cutoff = value * scaler.scale_[feature] + scaler.mean_[feature]
        operator = "<=" if row[0, feature] <= value else ">"
        path.append(f"{scaler.feature_names_in_[feature]} {operator} {cutoff:.2f}")
    return {"decisionPath": path, "treeClassCode": int(model.predict(row)[0])}

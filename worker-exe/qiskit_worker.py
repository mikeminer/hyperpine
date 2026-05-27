import json
import math
import sys
from hashlib import sha256


def stable_noise(candidate):
    raw = json.dumps(candidate, sort_keys=True).encode("utf-8")
    digest = sha256(raw).hexdigest()
    return int(digest[:8], 16) / 0xFFFFFFFF


def classical_score(candidate):
    fast = candidate.get("fastEma", 9)
    slow = candidate.get("slowEma", 26)
    rsi = candidate.get("rsiLength", 14)
    atr = candidate.get("atrMult", 2.0)
    separation = max(1, slow - fast)
    balance = 1.0 / (1.0 + abs(rsi - 14) / 14.0)
    risk = 1.0 / (1.0 + abs(atr - 2.0))
    trend = min(separation / 24.0, 1.4)
    return 0.45 * balance + 0.35 * risk + 0.2 * trend + stable_noise(candidate) * 0.05


def qiskit_rank(candidates):
    try:
        from qiskit import QuantumCircuit
        from qiskit.quantum_info import Statevector
    except Exception as exc:
        ranked = sorted(candidates, key=classical_score, reverse=True)
        return {
            "qiskit_available": False,
            "error": str(exc),
            "best_candidate": ranked[0] if ranked else None,
            "ranked": ranked,
            "note": "Qiskit non disponibile sul client; fallback deterministico usato."
        }

    qubits = max(1, math.ceil(math.log2(max(1, len(candidates)))))
    circuit = QuantumCircuit(qubits)

    for index, candidate in enumerate(candidates):
        score = classical_score(candidate)
        angle = min(math.pi, max(0.0, score * math.pi))
        target = index % qubits
        circuit.ry(angle, target)
        if qubits > 1:
            circuit.cx(target, (target + 1) % qubits)

    state = Statevector.from_instruction(circuit)
    probabilities = state.probabilities_dict()
    ranked = []
    for index, candidate in enumerate(candidates):
        state_key = format(index % (2**qubits), f"0{qubits}b")
        ranked.append(
            {
                "candidate": candidate,
                "classical_score": round(classical_score(candidate), 5),
                "quantum_probability": round(float(probabilities.get(state_key, 0.0)), 5)
            }
        )

    ranked.sort(key=lambda item: (item["quantum_probability"], item["classical_score"]), reverse=True)
    return {
        "qiskit_available": True,
        "qubits": qubits,
        "best_candidate": ranked[0]["candidate"] if ranked else None,
        "ranked": ranked,
        "note": "Ranking prodotto con circuito Qiskit locale e Statevector simulator."
    }


def main():
    payload = json.loads(sys.stdin.read() or "{}")
    candidates = payload.get("candidates") or []
    result = qiskit_rank(candidates)
    result["objective"] = payload.get("objective")
    result["constraints"] = payload.get("constraints")
    print(json.dumps(result))


if __name__ == "__main__":
    main()

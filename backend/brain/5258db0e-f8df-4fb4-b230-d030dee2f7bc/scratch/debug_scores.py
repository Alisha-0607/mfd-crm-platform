"""Debug: score clean rows to see why LLM is being called."""
import sys
sys.path.insert(0, r"c:\Users\alish\Downloads\mfd-crm-platform\backend")

from agents.auditor.client_matcher import ClientCandidate, _score_candidate, match_clients_batch
from rapidfuzz import fuzz

candidates = [
    ClientCandidate(client_id='c1', full_name='Aarav Demo Sharma', pan_hash='hash1', known_folios=['101/DEMO/01','101/DEMO/02'], known_isins=['INF965501011','INF174K01033'], known_schemes=[], history_count=0),
    ClientCandidate(client_id='c2', full_name='Priya Demo Patel', pan_hash='hash2', known_folios=['202/DEMO/01','202/DEMO/02'], known_isins=['INF200K01022','INF740K01044'], known_schemes=[], history_count=0),
    ClientCandidate(client_id='c3', full_name='Rohan Demo Iyer', pan_hash='hash3', known_folios=['303/DEMO/01'], known_isins=['INF789K01077'], known_schemes=[], history_count=0),
    ClientCandidate(client_id='c4', full_name='Neha Demo Gupta', pan_hash='hash4', known_folios=['404/DEMO/01','404/DEMO/02'], known_isins=['INF209K01055','INF277K01088'], known_schemes=[], history_count=0),
    ClientCandidate(client_id='c5', full_name='Vikram Demo Verma', pan_hash='hash5', known_folios=['505/DEMO/01'], known_isins=['INF846K01066'], known_schemes=[], history_count=0),
]

rows = [
    {'investor_name': 'Aarav Demo Sharma', 'folio_number': '101/DEMO/01', 'isin': 'INF965501011', 'scheme_name': 'HDFC Top 100', 'amount': 26600},
    {'investor_name': 'Priya Demo Patel', 'folio_number': '202/DEMO/01', 'isin': 'INF200K01022', 'scheme_name': 'SBI Bluechip', 'amount': 44550},
    {'investor_name': 'Rohan Demo Iyer', 'folio_number': '303/DEMO/01', 'isin': 'INF789K01077', 'scheme_name': 'UTI Nifty', 'amount': 53440},
    {'investor_name': 'Neha Demo Gupta', 'folio_number': '404/DEMO/01', 'isin': 'INF209K01055', 'scheme_name': 'Mirae', 'amount': 51980},
    {'investor_name': 'Vikram Demo Verma', 'folio_number': '505/DEMO/01', 'isin': 'INF846K01066', 'scheme_name': 'Axis', 'amount': 19580},
    {'investor_name': 'Priya Demo Patel', 'folio_number': '202/DEMO/02', 'isin': 'INF740K01044', 'scheme_name': 'DSP Midcap', 'amount': 50200},
]

cand_names_lower = [c.full_name.strip().lower() for c in candidates]

print("=== Individual scores ===")
for row in rows:
    scores = []
    for c in candidates:
        my_name = c.full_name.strip().lower()
        unique = True
        for other_name in cand_names_lower:
            if other_name == my_name:
                continue
            if fuzz.token_sort_ratio(my_name, other_name) > 90:
                unique = False
        score, signals = _score_candidate(row, c, name_is_unique=unique)
        scores.append((score, c.full_name, signals))
    scores.sort(reverse=True)
    top = scores[0]
    runner = scores[1] if len(scores) > 1 else None
    is_middle = 70.0 <= top[0] < 92.0
    is_close = runner and (top[0] - runner[0] < 8.0) and top[0] >= 65.0
    print(f"Row '{row['investor_name']}' folio={row['folio_number']}")
    print(f"  Top: {top[1]} score={top[0]} middle={is_middle} close={is_close}")
    if runner:
        print(f"  Runner: {runner[1]} score={runner[0]}")
    print()

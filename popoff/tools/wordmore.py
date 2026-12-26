# Builds popoff/src/wordmore.js: every other real word that fits a Wordplay topic.
#   pip install wordfreq pronouncing english-words && python3 popoff/tools/wordmore.py
# wordtopics.js holds the well-known answers (what CPUs say, what the recap shows). A player
# who types a less common word that truly fits ("hoe" rhymes with SNOW) must still be right,
# so this file lists the rest. They are accepted and never suggested.
#   rhymes: the CMU pronouncing dictionary decides. The last syllable has to carry a stress and
#           sound the same from its vowel on (below, tomorrow and rainbow rhyme with snow; window does not).
#   spelling topics: any dictionary word, or a plain -s/-ed/-ing form of one, that fits the pattern.
import json, os, re, sys
from wordfreq import zipf_frequency, top_n_list
import pronouncing
from english_words import get_english_words_set

HERE = os.path.dirname(os.path.abspath(__file__))
src = open(os.path.join(HERE, '..', 'src', 'wordtopics.js')).read()
TOPICS = json.loads(src[src.index('['):src.rindex(']') + 1])

DICT_ANY = get_english_words_set(['gcide', 'web2'], lower=False, alpha=True)
DICT = {w for w in DICT_ANY if w.islower()}
NAMES = {w.lower() for w in DICT_ANY if not w.islower()} - DICT
MODERN = set('cafe podcast email website online selfie emoji app apps blog internet laptop smartphone software hashtag wifi okay'.split())
# never accepted: slurs. (Plain rude words that fit are accepted, just never suggested.)
HARD = set('''nigger niggers nigga niggas fag fags faggot faggots retard retards dyke dykes tranny chink chinks spic spics
kike kikes wetback gook gooks coon coons negro negroes paki pakis raghead towelhead'''.split())
THREE = set('''bee baa bow cay doe emu ewe fee fey fie fro gay gee goo hay hew hey hoe hue jar jay joe kay lea lee lye mow
nay pee pew pho poo pro ray roe row sow sty sue tee toe tow wry yew zed zee doh err coo fay par mar tat ole hun dun nee rho psi
chi lou ted ned mel mae flo lew moe poe kat nat jed kai tai ave tri aye bye dye eye rye pie tie die lie guy buy why try fly fry
cry dry ply pry shy sky sly spy thy sea key ski tea pea she the bat fat hat mat pat rat sat vat gnat bar car far tar bed fed led
red wed bun gun nun pun run sun ton won one son day lay may pay say way hey due few new zoo you two too who dew jew cue moo boo
woo loo rue mew goo low owe tow sew ago ego duo dan jan man pan ran tan van can fan ban zen cab oar'''.split())
DENY = set('anti singh ching ming ling shing xing hing chun yun munn dunne thun brun bunn dat ged aka ltd pre'.split())
SHORT = set('be he we me she see go no so to do my by hi oh ok up us is it in on at an am as if of or ox ax pi'.split())

def stems(w):
    out = []
    if w.endswith('ies'): out.append(w[:-3] + 'y')
    if w.endswith('es'): out.append(w[:-2])
    if w.endswith('s'): out.append(w[:-1])
    if w.endswith('ied'): out.append(w[:-3] + 'y')
    if w.endswith('ed'): out += [w[:-2], w[:-1]] + ([w[:-3]] if len(w) > 4 and w[-3] == w[-4] else [])
    if w.endswith('ing'): out += [w[:-3], w[:-3] + 'e'] + ([w[:-4]] if len(w) > 5 and w[-4] == w[-5] else [])
    if w.endswith('er') or w.endswith('ly'): out += [w[:-2], w[:-1]]
    if w.endswith('est'): out += [w[:-3], w[:-2]]
    return [s for s in out if len(s) > 2]

def real(w, names_ok=False):
    if not re.fullmatch(r'[a-z]+', w) or w in HARD: return False
    if len(w) < 3: return w in SHORT
    if len(w) == 3: return w in THREE               # three-letter dictionary entries are full of abbreviations
    if not re.search(r'[aeiouy]', w) or w in DENY: return False
    z = zipf_frequency(w, 'en')
    if w in MODERN: return True
    if z < 1.5: return False                        # in a dictionary but not in use: nobody types these, and they are most of the size
    if w in DICT: return True
    if z >= 1.8 and any(s in DICT for s in stems(w)): return True
    return names_ok and z >= 3.3 and w in NAMES        # a rhyme is a sound: well-known names count (Joe, Kay)

VOWEL = re.compile(r'[A-Z]+[012]')
def tails(word):  # what a rhyme has to match, for every way the word is said
    out = set()
    for ph in pronouncing.phones_for_word(word):
        p = ph.split(); k = max(i for i, x in enumerate(p) if VOWEL.fullmatch(x))
        if p[k][-1] in '12': out.add(' '.join([p[k][:-1]] + p[k + 1:]))
    return out

pronouncing.init_cmu()
BY_TAIL = {}
for w, ph in pronouncing.pronunciations:
    p = ph.split(); ks = [i for i, x in enumerate(p) if VOWEL.fullmatch(x)]
    if not ks or p[ks[-1]][-1] == '0': continue
    BY_TAIL.setdefault(' '.join([p[ks[-1]][:-1]] + p[ks[-1] + 1:]), set()).add(w)

VOCAB = sorted({w for w in DICT if len(w) > 2} | {w for w in top_n_list('en', 300000) if re.fullmatch(r'[a-z]+', w)})
def fits(tid):
    kind, key = tid.split('-', 1)
    if kind == 'rhyme':
        c = set()
        for t in tails(key): c |= BY_TAIL.get(t, set())
        return [w for w in c if w != key and real(w, True)]
    test = {'end': lambda w: w.endswith(key) and len(w) > len(key) + 1,
            'dbl': lambda w: key * 1 in w and len(w) > 3,
            'has': lambda w: key in w and len(w) > 3,
            'in': lambda w: key in w and w != key and len(w) > len(key) + 1,
            'pre': lambda w: w.startswith(key) and len(w) >= len(key) + 3}[kind]
    return [w for w in VOCAB if test(w) and real(w)]

OUT = {}; total = 0
for t in TOPICS:
    have = {w.lower() for w in t['list'].split('|')}
    have |= {w + 's' for w in have} | {w[:-1] for w in have if w.endswith('s')}
    more = sorted(set(fits(t['id'])) - have, key=lambda w: (-zipf_frequency(w, 'en'), w))
    # three bands by how common the word is: common words that were left off the main list earn a
    # little, obscure ones the most
    bands = [[w for w in more if zipf_frequency(w, 'en') >= 3.5], [w for w in more if 2.3 <= zipf_frequency(w, 'en') < 3.5], [w for w in more if zipf_frequency(w, 'en') < 2.3]]
    OUT[t['id']] = [' '.join(b) for b in bands]; total += len(more)
    print(f"{t['id']:12} {len(have)//3:4} listed  +{len(more):5}  " + ' '.join(more[:16] if 'full' not in sys.argv else more))
js = ['// Generated by popoff/tools/wordmore.py (wordfreq CC BY-SA 4.0, CMU pronouncing dictionary, web2 + GCIDE word lists).',
      '// Every other real word that fits a Wordplay topic: accepted when typed, never suggested. Do not edit by hand.',
      '// Per topic: [common, less common, obscure], space separated.',
      'export const WORD_MORE = ' + json.dumps(OUT, indent=0) + ';', '']
path = os.path.join(HERE, '..', 'src', 'wordmore.js')
open(path, 'w').write('\n'.join(js))
print(total, 'words,', os.path.getsize(path) // 1024, 'KB')

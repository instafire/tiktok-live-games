import sys, os, json, urllib.request, base64
sys.path.insert(0, '/opt/muse/skills/custom-connector-setup/bin')
from dynamic_credentials import add_surrogate_to_request, read_json_response
ROOT = os.path.expanduser('~/workspace/tiktok-live-games')
REPO = 'instafire/tiktok-live-games'
msg = sys.argv[1]; paths = sys.argv[2:]
def api(method, path, body=None):
    req = urllib.request.Request(f'https://api.github.com{path}',
        data=json.dumps(body).encode() if body is not None else None, method=method,
        headers={'Accept':'application/vnd.github+json','User-Agent':'mya','Content-Type':'application/json'})
    add_surrogate_to_request(req, 'custom.github', allowed_hosts=['api.github.com'])
    with urllib.request.urlopen(req, timeout=180) as r:
        return read_json_response(r)
branch = api('GET', f'/repos/{REPO}/branches/main')
head = branch['commit']['sha']; base_tree = branch['commit']['commit']['tree']['sha']
items = []
for p in paths:
    data = open(os.path.join(ROOT,p),'rb').read()
    blob = api('POST', f'/repos/{REPO}/git/blobs', {'content': base64.b64encode(data).decode(), 'encoding':'base64'})
    items.append({'path':p,'mode':'100644','type':'blob','sha':blob['sha']})
tree = api('POST', f'/repos/{REPO}/git/trees', {'base_tree': base_tree, 'tree': items})
commit = api('POST', f'/repos/{REPO}/git/commits', {'message': msg, 'tree': tree['sha'], 'parents':[head]})
api('PATCH', f'/repos/{REPO}/git/refs/heads/main', {'sha': commit['sha']})
print('COMMIT', commit['sha'], 'files', len(paths))

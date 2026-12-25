"""Exercise the npm launcher against a real navop-server from another checkout."""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile


def check_default_command(launcher, node, root):
    key = root / 'key'
    key.write_text('npm-test-password\n')
    env = dict(os.environ, NAVOP_DATA_DIR=str(root), NAVOP_MASTER_KEY_FILE=str(key))
    command = [node, launcher]
    subprocess.run(smoke.command(command, 'init'), env=env, check=True)
    version = subprocess.check_output(
        smoke.command(command, '--version'), env=env, text=True,
    ).strip()
    assert version.startswith('navop-server '), version

    client = smoke.Client(command, env, default_command=True)
    tools = {tool['name'] for tool in client.call('tools/list', {})['result']['tools']}
    assert 'connections_list' in tools, tools
    client.close()


def main():
    binary = str(Path(sys.argv[1]).resolve())
    launcher = str(Path(sys.argv[2]).resolve())
    server_root = Path(sys.argv[3]).resolve()
    sys.path.insert(0, str(server_root / 'apps/navop-server/tests'))
    global smoke
    import smoke

    node = shutil.which('node')
    assert node, 'node is required for npm launcher smoke test'
    os.environ['NAVOP_MCP_SERVER_BINARY'] = binary
    with tempfile.TemporaryDirectory() as directory:
        check_default_command(launcher, node, Path(directory))
    with tempfile.TemporaryDirectory() as directory:
        # Direct smoke.py covers Rust serve/shutdown on Windows; Node cannot
        # portably forward the console CTRL_BREAK_EVENT to its child there.
        smoke.test([node, launcher], Path(directory), tcp=os.name != 'nt')


if __name__ == '__main__':
    main()

"""Static AST Security Scanner for AgentDeveloper proposals.

Analyzes generated code WITHOUT importing or executing it.
Rejects forbidden imports, unsafe system calls, secret leaks, DDL statements,
environment variable accesses, unallowed network calls, and paths outside project.
Returns findings with file and line only, never code content.
"""

import ast
import re
from typing import Any, Dict, List, Optional, Set
from urllib.parse import urlparse

# Default empty allowed hosts list
DEFAULT_ALLOWED_HOSTS: List[str] = []

# Forbidden module imports
FORBIDDEN_MODULES: Set[str] = {
    "subprocess",
    "importlib",
    "socket",
    "ctypes",
    "pickle",
}

# Forbidden built-ins and functions
FORBIDDEN_FUNCS: Set[str] = {
    "eval",
    "exec",
    "compile",
    "__import__",
}

# Dangerous DDL and write keywords
FORBIDDEN_SQL_KEYWORDS = (
    "DROP",
    "ALTER",
    "TRUNCATE",
    "CREATE TABLE",
    "GRANT",
    "DELETE FROM",
)

# Secret detection patterns
SECRET_REGEX = re.compile(
    r"(ghp_[A-Za-z0-9_]{16,}|"
    r"gho_[A-Za-z0-9_]{16,}|"
    r"sk_live_[A-Za-z0-9_]{16,}|"
    r"AKIA[0-9A-Z]{16}|"
    r"bearer\s+[A-Za-z0-9_\-\.]{16,}|"
    r"BEGIN[ A-Za-z0-9_\-]*PRIVATE\s+KEY|"
    r"AIzaSy[A-Za-z0-9_-]{33})",
    re.IGNORECASE,
)


class Finding(Dict[str, Any]):
    """Represents a scanner finding with file, line, and reason only (never code)."""

    def __init__(self, file: str, line: int, reason: str):
        super().__init__(file=file, line=line, reason=reason)


def _is_testclient_call_or_ref(node: Optional[ast.AST]) -> bool:
    """Check if an AST node is TestClient(...) or TestClient."""
    if node is None:
        return False
    if isinstance(node, ast.Call):
        func = node.func
        if isinstance(func, ast.Name) and func.id == "TestClient":
            return True
        if isinstance(func, ast.Attribute) and func.attr == "TestClient":
            return True
    elif isinstance(node, ast.Name) and node.id == "TestClient":
        return True
    elif isinstance(node, ast.Attribute) and node.attr == "TestClient":
        return True
    return False


def _is_testclient_receiver(receiver: ast.AST, testclient_vars: Set[str]) -> bool:
    """Returns True if receiver is TestClient, TestClient(...), or assigned from it."""
    if isinstance(receiver, ast.Name):
        if receiver.id in testclient_vars or receiver.id == "TestClient":
            return True
    elif isinstance(receiver, ast.Attribute):
        if receiver.attr in testclient_vars or receiver.attr == "TestClient":
            return True
    elif isinstance(receiver, ast.Call):
        func = receiver.func
        if isinstance(func, ast.Name) and func.id == "TestClient":
            return True
        if isinstance(func, ast.Attribute) and func.attr == "TestClient":
            return True
    return False


class TestClientCollector(ast.NodeVisitor):
    """Collects variable names assigned from TestClient(...) in the AST."""

    def __init__(self) -> None:
        self.testclient_vars: Set[str] = set()

    def _extract_names(self, target: ast.AST) -> List[str]:
        if isinstance(target, ast.Name):
            return [target.id]
        elif isinstance(target, ast.Attribute):
            return [target.attr]
        elif isinstance(target, (ast.Tuple, ast.List)):
            names: List[str] = []
            for elt in target.elts:
                names.extend(self._extract_names(elt))
            return names
        return []

    def visit_Assign(self, node: ast.Assign) -> None:
        if _is_testclient_call_or_ref(node.value):
            for t in node.targets:
                for name in self._extract_names(t):
                    self.testclient_vars.add(name)
        self.generic_visit(node)

    def visit_AnnAssign(self, node: ast.AnnAssign) -> None:
        if node.value and _is_testclient_call_or_ref(node.value):
            for name in self._extract_names(node.target):
                self.testclient_vars.add(name)
        self.generic_visit(node)

    def visit_With(self, node: ast.With) -> None:
        for item in node.items:
            if _is_testclient_call_or_ref(item.context_expr):
                if item.optional_vars:
                    for name in self._extract_names(item.optional_vars):
                        self.testclient_vars.add(name)
        self.generic_visit(node)


class CodeASTVisitor(ast.NodeVisitor):
    """Visits AST nodes to detect security violations statically."""

    def __init__(
        self,
        filename: str,
        allowed_hosts: Optional[List[str]] = None,
        testclient_vars: Optional[Set[str]] = None,
        allow_generated_testclient: bool = False,
    ):
        self.filename = filename
        self.allowed_hosts = set(allowed_hosts or DEFAULT_ALLOWED_HOSTS)
        self.findings: List[Finding] = []
        self.testclient_vars: Set[str] = set(testclient_vars or [])
        self.allow_generated_testclient = allow_generated_testclient

    def add_finding(self, line: int, reason: str) -> None:
        self.findings.append(Finding(file=self.filename, line=line, reason=reason))

    def visit_Import(self, node: ast.Import) -> None:
        for alias in node.names:
            base_mod = alias.name.split(".")[0]
            if base_mod in FORBIDDEN_MODULES:
                self.add_finding(node.lineno, f"Forbidden import: {alias.name}")
            elif alias.name in (
                "app.config",
                "app.security",
                "app.db",
            ) or alias.name.startswith(("app.config.", "app.security.", "app.db.")):
                self.add_finding(
                    node.lineno, f"Forbidden import of framework module: {alias.name}"
                )
            elif alias.name in ("dotenv",) or alias.name.startswith("dotenv."):
                self.add_finding(node.lineno, "Forbidden import of environment loader")
        self.generic_visit(node)

    def visit_ImportFrom(self, node: ast.ImportFrom) -> None:
        mod = node.module or ""
        base_mod = mod.split(".")[0] if mod else ""

        if base_mod in FORBIDDEN_MODULES:
            self.add_finding(node.lineno, f"Forbidden import from module: {mod}")

        elif mod in ("app.config", "app.security", "app.db") or mod.startswith(
            ("app.config.", "app.security.", "app.db.")
        ):
            self.add_finding(
                node.lineno, f"Forbidden import of framework module: {mod}"
            )

        elif mod == "app":
            for alias in node.names:
                if alias.name in ("config", "security", "db"):
                    self.add_finding(
                        node.lineno,
                        f"Forbidden import of framework module: app.{alias.name}",
                    )

        elif mod == "os":
            for alias in node.names:
                if alias.name in ("system", "popen"):
                    self.add_finding(
                        node.lineno, f"Forbidden os function import: {alias.name}"
                    )
                elif alias.name in ("environ", "getenv", "environb", "putenv"):
                    self.add_finding(
                        node.lineno,
                        f"Forbidden environment access import: {alias.name}",
                    )

        elif mod == "shutil":
            for alias in node.names:
                if alias.name == "rmtree":
                    self.add_finding(
                        node.lineno, "Forbidden shutil function import: rmtree"
                    )

        elif mod in ("dotenv",) or mod.startswith("dotenv."):
            self.add_finding(node.lineno, "Forbidden environment loader import: dotenv")

        self.generic_visit(node)

    def visit_Call(self, node: ast.Call) -> None:
        # Check direct calls like eval(), exec(), compile(), __import__()
        if isinstance(node.func, ast.Name):
            func_name = node.func.id
            if func_name in FORBIDDEN_FUNCS:
                self.add_finding(node.lineno, f"Forbidden built-in call: {func_name}")
            elif func_name == "open":
                self._check_open_call(node)
            elif func_name in ("getenv",):
                self.add_finding(
                    node.lineno, "Forbidden direct environment access call: getenv"
                )
            elif func_name == "urlopen":
                self.add_finding(
                    node.lineno, "Forbidden network call: HTTP calls are not permitted"
                )

        # Check attribute calls like os.system(), os.popen(), shutil.rmtree()
        elif isinstance(node.func, ast.Attribute):
            attr_name = node.func.attr
            if isinstance(node.func.value, ast.Name):
                obj_name = node.func.value.id
                if obj_name == "os" and attr_name in ("system", "popen"):
                    self.add_finding(
                        node.lineno, f"Forbidden os system execution: os.{attr_name}"
                    )
                elif obj_name == "os" and attr_name in ("getenv", "putenv"):
                    self.add_finding(
                        node.lineno, f"Forbidden os environment access: os.{attr_name}"
                    )
                elif obj_name == "shutil" and attr_name == "rmtree":
                    self.add_finding(
                        node.lineno, "Forbidden directory removal: shutil.rmtree"
                    )

            # Check HTTP library calls (requests, httpx, aiohttp, urllib)
            self._check_http_call(node)

        self.generic_visit(node)

    def visit_Attribute(self, node: ast.Attribute) -> None:
        # Check os.environ accesses
        if isinstance(node.value, ast.Name):
            if node.value.id == "os" and node.attr in ("environ", "environb"):
                self.add_finding(
                    node.lineno, "Forbidden environment access: os.environ"
                )
            elif node.value.id == "shutil" and node.attr == "rmtree":
                self.add_finding(
                    node.lineno, "Forbidden attribute reference: shutil.rmtree"
                )
            elif node.value.id == "os" and node.attr in ("system", "popen"):
                self.add_finding(
                    node.lineno, f"Forbidden attribute reference: os.{node.attr}"
                )
        self.generic_visit(node)

    def visit_Name(self, node: ast.Name) -> None:
        if isinstance(node.ctx, ast.Load) and node.id in FORBIDDEN_FUNCS:
            self.add_finding(node.lineno, f"Forbidden built-in reference: {node.id}")
        self.generic_visit(node)

    def visit_Constant(self, node: ast.Constant) -> None:
        if isinstance(node.value, str):
            text = node.value

            # Check forbidden SQL DDL / manipulation keywords
            for keyword in FORBIDDEN_SQL_KEYWORDS:
                pattern = rf"\b{re.escape(keyword)}\b"
                if re.search(pattern, text, re.IGNORECASE):
                    self.add_finding(
                        node.lineno, f"Forbidden SQL keyword in string: {keyword}"
                    )

            # Check secret leakage
            if SECRET_REGEX.search(text):
                self.add_finding(node.lineno, "Forbidden secret pattern detected")

        self.generic_visit(node)

    def _check_open_call(self, node: ast.Call) -> None:
        """Inspects open() calls to ensure they do not access paths outside project."""
        if not node.args:
            self.add_finding(node.lineno, "Forbidden open() call without path argument")
            return

        first_arg = node.args[0]
        if isinstance(first_arg, ast.Constant) and isinstance(first_arg.value, str):
            path_val = first_arg.value
            # Must not be absolute and must not contain ..
            if (
                path_val.startswith("/")
                or "\\" in path_val
                or bool(re.match(r"^[a-zA-Z]:", path_val))
                or ".." in path_val.split("/")
            ):
                self.add_finding(
                    node.lineno,
                    "Forbidden open() call referencing path outside project",
                )
        else:
            # Dynamic path argument in open()
            self.add_finding(
                node.lineno, "Forbidden dynamic path argument in open() call"
            )

    def _check_http_call(self, node: ast.Call) -> None:
        """Inspects HTTP requests to verify destination host against ALLOWED_HOSTS."""
        if not isinstance(node.func, ast.Attribute):
            return

        attr = node.func.attr
        http_methods = {
            "get",
            "post",
            "put",
            "delete",
            "patch",
            "head",
            "options",
            "request",
        }

        # Do not flag if receiver is TestClient, TestClient(...), or a variable assigned from it
        if _is_testclient_receiver(node.func.value, self.testclient_vars):
            return

        value_name = getattr(node.func.value, "id", None) or getattr(
            node.func.value, "attr", None
        )

        # In files under backend/tests/generated/, do not flag .get/.post/.put/.delete/.request
        # if the file imports TestClient from fastapi.testclient AND imports none of
        # requests, httpx, urllib, aiohttp, socket, http.client. Everything else stays blocked.
        if (
            self.allow_generated_testclient
            and attr in {"get", "post", "put", "delete", "request"}
            and value_name
            not in {"requests", "httpx", "aiohttp", "urllib", "socket", "http"}
        ):
            return

        is_http_call = False

        http_receivers = {
            "requests",
            "httpx",
            "http_client",
            "client",
            "session",
            "aiohttp",
            "urllib",
            "http",
            "conn",
            "connection",
        }

        if value_name in http_receivers and attr in http_methods:
            is_http_call = True
        elif attr == "urlopen":
            is_http_call = True
        elif (
            isinstance(node.func.value, ast.Attribute)
            and node.func.value.attr in ("client", "request")
            and attr in http_methods
        ):
            is_http_call = True

        if is_http_call:
            # Check host against allowed hosts
            if not self.allowed_hosts:
                self.add_finding(
                    node.lineno, "Forbidden network call: HTTP calls are not permitted"
                )
                return

            # Check if url arg is static and allowed
            url_str = None
            if (
                node.args
                and isinstance(node.args[0], ast.Constant)
                and isinstance(node.args[0].value, str)
            ):
                url_str = node.args[0].value
            else:
                for kw in node.keywords:
                    if (
                        kw.arg == "url"
                        and isinstance(kw.value, ast.Constant)
                        and isinstance(kw.value.value, str)
                    ):
                        url_str = kw.value.value
                        break

            if not url_str:
                self.add_finding(
                    node.lineno,
                    "Forbidden dynamic HTTP destination: cannot verify host",
                )
                return

            parsed = urlparse(url_str)
            host = parsed.netloc or parsed.path
            if host not in self.allowed_hosts:
                self.add_finding(
                    node.lineno, f"Forbidden HTTP call to unauthorized host: {host}"
                )


def scan_file(
    file_path: str,
    content: str,
    allowed_hosts: Optional[List[str]] = None,
) -> List[Finding]:
    """
    Scans a single file. Non-.py files (e.g. README.md) are checked for secrets and DDL.
    Python files are parsed into AST and analyzed without execution or import.
    """
    findings: List[Finding] = []

    # Non-Python files (e.g. README.md)
    if not file_path.endswith(".py"):
        lines = content.splitlines()
        for idx, line in enumerate(lines, start=1):
            for keyword in FORBIDDEN_SQL_KEYWORDS:
                if re.search(rf"\b{re.escape(keyword)}\b", line, re.IGNORECASE):
                    findings.append(
                        Finding(
                            file=file_path,
                            line=idx,
                            reason=f"Forbidden SQL keyword: {keyword}",
                        )
                    )
            if SECRET_REGEX.search(line):
                findings.append(
                    Finding(
                        file=file_path,
                        line=idx,
                        reason="Forbidden secret pattern detected",
                    )
                )
        return findings

    # Python AST scanning
    try:
        tree = ast.parse(content, filename=file_path)
    except SyntaxError as syn_err:
        findings.append(
            Finding(
                file=file_path,
                line=syn_err.lineno or 1,
                reason=f"SyntaxError in generated code: {syn_err.msg}",
            )
        )
        return findings

    collector = TestClientCollector()
    collector.visit(tree)

    # Check if file is under backend/tests/generated/
    norm_path = file_path.replace("\\", "/").strip()
    is_generated_test = (
        norm_path.startswith("backend/tests/generated/")
        or "/backend/tests/generated/" in norm_path
        or norm_path.startswith("tests/generated/")
        or "/tests/generated/" in norm_path
    )

    has_testclient_import = False
    has_forbidden_network_import = False

    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                name = alias.name
                root = name.split(".")[0]
                if root in {"requests", "httpx", "urllib", "aiohttp", "socket"}:
                    has_forbidden_network_import = True
                elif name == "http.client" or name.startswith("http.client."):
                    has_forbidden_network_import = True
        elif isinstance(node, ast.ImportFrom):
            mod = node.module or ""
            root = mod.split(".")[0] if mod else ""
            if mod == "fastapi.testclient":
                for alias in node.names:
                    if alias.name == "TestClient":
                        has_testclient_import = True
            if root in {"requests", "httpx", "urllib", "aiohttp", "socket"}:
                has_forbidden_network_import = True
            elif mod == "http.client" or mod.startswith("http.client."):
                has_forbidden_network_import = True
            elif mod == "http":
                for alias in node.names:
                    if alias.name == "client":
                        has_forbidden_network_import = True

    allow_generated_testclient = (
        is_generated_test and has_testclient_import and not has_forbidden_network_import
    )

    visitor = CodeASTVisitor(
        filename=file_path,
        allowed_hosts=allowed_hosts,
        testclient_vars=collector.testclient_vars,
        allow_generated_testclient=allow_generated_testclient,
    )
    visitor.visit(tree)
    return visitor.findings


def scan_proposal_files(
    files: List[Dict[str, Any]],
    allowed_hosts: Optional[List[str]] = None,
) -> List[Finding]:
    """Scans all proposal files and aggregates findings."""
    all_findings: List[Finding] = []
    for file_info in files:
        path = file_info.get("path", "")
        content = file_info.get("content", "")
        file_findings = scan_file(path, content, allowed_hosts=allowed_hosts)
        all_findings.extend(file_findings)
    return all_findings

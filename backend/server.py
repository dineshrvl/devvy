"""The Devvy backend (FastAPI): the local engine (engine.py) for the desktop app and the VS Code
extension, and in public mode (DEVVY_PUBLIC=1, public_guard.py) the hosted file-tool server.

Most tool routes live in packages mounted at the end of this file: studio/ (/api/studio/*),
scheduling/ (/api/cron, /api/hooks), licensing/ (/api/license), connectors/ (/api/connect) and
stats/. This file keeps the health check and the older routes the app still calls: Collections
(collections_routes.py), the gRPC tester's fallback, the shell runner, S3 and Docker.
"""
from fastapi import FastAPI, APIRouter, HTTPException, Depends, UploadFile, File as FastAPIFile
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from fastapi.responses import StreamingResponse
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
import os
import logging
from pathlib import Path
from pydantic import BaseModel
from typing import Optional, Dict
import json
import subprocess
import threading
import tempfile
import io


ROOT_DIR = Path(__file__).parent

# Load environment files based on mode
env_file = ROOT_DIR / '.env.desktop' if os.environ.get('APP_MODE') == 'desktop' else ROOT_DIR / '.env'
if env_file.exists():
    load_dotenv(env_file)
else:
    # Fallback to default environment variables for desktop mode
    if os.environ.get('APP_MODE') == 'desktop':
        # The database file (schedules, collections): see scheduling/store.py db_path().
        os.environ.setdefault('DATABASE_URL', 'sqlite+aiosqlite:///./devtools.db')
        os.environ.setdefault('CORS_ORIGINS', '*')

# Create the main app without a prefix
app = FastAPI()

# Create a router with the /api prefix
api_router = APIRouter(prefix="/api")


# The gRPC tester's fallback route (/api/grpc/call) still asks for the old sign-in token that the
# app has always sent there. There are no user accounts any more: that token is the only one.
_bearer = HTTPBearer()

async def require_desktop_token(credentials: HTTPAuthorizationCredentials = Depends(_bearer)) -> dict:
    if credentials.credentials != 'desktop-token':
        raise HTTPException(status_code=401, detail="Invalid or expired token")
    return {'id': 'desktop-user'}


# Who answers the health check: the VS Code extension and the desktop app use a backend at a known
# address only when it says it is a Devvy engine of this generation (an older engine, such as the
# one the removed desktop app left on port 8001, answers without "engine" and is not adopted).
ENGINE_API = 2
try:
    _VERSION = json.loads((ROOT_DIR / "version.json").read_text())["version"]
except Exception:
    _VERSION = "0"


@api_router.get("/")
async def root():
    return {"message": "Developer Productivity Suite API", "engine": "devvy", "version": _VERSION, "api": ENGINE_API}


# Collections (/api/collections, /api/folders, /api/saved-items), desktop engine only
from collections_routes import router as collections_router
api_router.include_router(collections_router)



# ========== gRPC PROXY ENDPOINT ==========

class GrpcCallRequest(BaseModel):
    server_url: str
    service: str
    method: str
    request: dict
    metadata: dict = {}
    proto_content: str


@api_router.post("/grpc/call")
async def grpc_call(request: GrpcCallRequest, current_user: dict = Depends(require_desktop_token)):
    """
    Proxy endpoint for making gRPC calls.
    This endpoint receives proto file content, parses it, and makes a gRPC call.
    """
    # Validate proto content
    if not request.proto_content or not request.proto_content.strip():
        raise HTTPException(status_code=400, detail="Proto content is required")
    
    try:
        import grpc
        from google.protobuf import descriptor_pb2
        from google.protobuf.descriptor_pool import DescriptorPool
        from google.protobuf.message_factory import MessageFactory
        from google.protobuf import json_format
        import tempfile
        import subprocess
        import os as os_module
        
        # Save proto content to a temporary file
        with tempfile.NamedTemporaryFile(mode='w', suffix='.proto', delete=False) as proto_file:
            proto_file.write(request.proto_content)
            proto_file_path = proto_file.name
        
        # Compile the proto file to get descriptor
        descriptor_set_file = proto_file_path + '.desc'
        proto_dir = os_module.path.dirname(proto_file_path)
        compile_result = subprocess.run(
            ['protoc', f'--proto_path={proto_dir}', f'--descriptor_set_out={descriptor_set_file}', 
             f'--include_imports', proto_file_path],
            capture_output=True,
            text=True
        )
        
        if compile_result.returncode != 0:
            raise HTTPException(
                status_code=400,
                detail=f"Failed to compile proto file: {compile_result.stderr}"
            )
        
        # Load the descriptor
        with open(descriptor_set_file, 'rb') as f:
            descriptor_set = descriptor_pb2.FileDescriptorSet()
            descriptor_set.ParseFromString(f.read())
        
        # Create a descriptor pool and register the descriptors
        pool = DescriptorPool()
        for file_descriptor_proto in descriptor_set.file:
            pool.Add(file_descriptor_proto)
        
        # Create a message factory
        factory = MessageFactory(pool)
        
        # Find the service and method descriptors
        service_descriptor = None
        for file_descriptor_proto in descriptor_set.file:
            for service in file_descriptor_proto.service:
                if service.name == request.service:
                    service_descriptor = service
                    break
            if service_descriptor:
                break
        
        if not service_descriptor:
            raise HTTPException(status_code=400, detail=f"Service '{request.service}' not found")
        
        # Find the method
        method_descriptor = None
        for method in service_descriptor.method:
            if method.name == request.method:
                method_descriptor = method
                break
        
        if not method_descriptor:
            raise HTTPException(status_code=400, detail=f"Method '{request.method}' not found")
        
        # Get the request and response message types
        request_type = pool.FindMessageTypeByName(method_descriptor.input_type.lstrip('.'))
        response_type = pool.FindMessageTypeByName(method_descriptor.output_type.lstrip('.'))
        
        # Create message instances
        request_message_class = factory.GetPrototype(request_type)
        response_message_class = factory.GetPrototype(response_type)
        
        # Convert JSON request to protobuf message
        request_message = json_format.ParseDict(request.request, request_message_class())
        
        # Create gRPC channel and make the call
        # The proxy, as the gRPC Tester's native calls choose it (studio/grpc_proxy.py).
        from studio import grpc_proxy
        channel = grpc.insecure_channel(request.server_url, options=grpc_proxy.channel_options(grpc_proxy.choose(request.server_url)))
        
        # Prepare metadata
        metadata_list = [(k, v) for k, v in request.metadata.items()]
        
        # Make the unary-unary call
        method_full_name = f'/{service_descriptor.full_name}/{request.method}'
        response = channel.unary_unary(
            method_full_name,
            request_serializer=lambda x: x.SerializeToString(),
            response_deserializer=response_message_class.FromString,
        )(request_message, metadata=metadata_list, timeout=30)
        
        # Convert response to dict
        response_dict = json_format.MessageToDict(response, preserving_proto_field_name=True)
        
        # Clean up temporary files
        os_module.unlink(proto_file_path)
        os_module.unlink(descriptor_set_file)
        
        channel.close()
        
        return {
            "response": response_dict,
            "metadata": {}
        }
        
    except HTTPException:
        # Re-raise HTTPExceptions (like 400 errors) as-is
        raise
    except grpc.RpcError as e:
        raise HTTPException(
            status_code=500,
            detail=f"gRPC Error: {e.code()}: {e.details()}"
        )
    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=f"Error making gRPC call: {str(e)}"
        )



# NOTE: app.include_router(api_router) is called at the end of the file, after all routes are defined.

# Public mode (DEVVY_PUBLIC=1): only the file tools are served; see public_guard.py.
# Added before CORS so CORS stays outermost and the guard's refusals still carry CORS headers.
import public_guard
if public_guard.enabled():
    app.add_middleware(public_guard.PublicGuard)

# Local engine (DEVVY_ENGINE_KEY set by engine.py): only the Devvy apps that know the key get in.
import engine_guard
if engine_guard.enabled():
    app.add_middleware(engine_guard.EngineGuard)

# Company server (DEVVY_COMPANY_SERVER=1): sign-in, roles, per-user data; see company/__init__.py and
# docs/guide/company-server.md. company.install() refuses to start without sign-in configured.
import company
_company = company.install(app, api_router) if company.enabled() else None

# Local mocks being called have their own CORS setting (engine_guard.MockAwareCORS).
# A company server allows only its own origin (cookies) and the desktop app and VS Code (bearer tokens).
app.add_middleware(
    engine_guard.MockAwareCORS,
    allow_credentials=True,
    allow_origins=_company.cfg.origins() if _company else os.environ.get('CORS_ORIGINS', '*').split(','),
    allow_origin_regex=company.config.CLIENT_ORIGIN_REGEX if _company else None,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

# ========== CRON MANAGER ==========

# Schedules (Cron Manager jobs and scheduled workflows), kept in SQLite and run by the scheduler in
# the local engine or a remote runner only: see scheduling/ and docs/workflows-scheduling.md.
import scheduling
scheduling.install(app, api_router)

# ========== SHELL SCRIPT EXECUTOR ==========

class ScriptExecuteRequest(BaseModel):
    script: str
    workingDir: Optional[str] = None
    env: Optional[Dict[str, str]] = None
    # A random id the app picks for this run, so Stop can end it (POST /api/execute-script/stop).
    runId: Optional[str] = None

class ScriptExecuteResponse(BaseModel):
    output: str
    exitCode: int
    executionTime: float
    stopped: bool = False

class ScriptStopRequest(BaseModel):
    runId: str

# Scripts running now, by the run id their request gave: only these can be stopped, and only by that id.
_SCRIPT_RUNS: Dict[str, "subprocess.Popen"] = {}
_SCRIPT_STOPPED: set = set()
_SCRIPT_RUNS_LOCK = threading.Lock()
SCRIPT_TIMEOUT_S = 300

@api_router.post("/execute-script", response_model=ScriptExecuteResponse)
def execute_script(request: ScriptExecuteRequest):
    """
    Execute a shell script and return output
    Security: Runs in isolated process with timeout
    A plain def: FastAPI runs it in a worker thread, so a script that runs for minutes does not stop
    the backend answering every other tool meanwhile. The script runs in its own process group, so
    Stop (and the time limit) end it together with everything it started.
    """
    import time
    from studio.exec_routes import refuse_public, run_process, without_engine_credentials
    refuse_public()
    start_time = time.time()
    run_id = (request.runId or "").strip()[:100] or None
    if run_id:
        with _SCRIPT_RUNS_LOCK:
            if run_id in _SCRIPT_RUNS:
                raise HTTPException(status_code=409, detail="A script with this run id is already running.")

    with tempfile.NamedTemporaryFile(mode='w', suffix='.sh', delete=False) as f:
        f.write(request.script)
        script_path = f.name
    try:
        os.chmod(script_path, 0o755)
        env = without_engine_credentials(dict(os.environ))
        if request.env:
            env.update(request.env)
        if request.workingDir and not os.path.isdir(request.workingDir):
            raise HTTPException(status_code=500, detail=f"No such folder: {request.workingDir}")

        def started(p):
            if run_id:
                with _SCRIPT_RUNS_LOCK:
                    _SCRIPT_RUNS[run_id] = p

        # run_process (studio/exec_routes.py) reads the output as it comes, ends the script's process
        # group at the time limit, and ends what the script left running in the background with its
        # output still open (`cmd &`), so the answer does not wait for it.
        try:
            r = run_process(['/bin/bash', script_path], cwd=request.workingDir or None, env=env, stdin=b"",
                            timeout=SCRIPT_TIMEOUT_S, on_start=started)
        finally:
            if run_id:
                with _SCRIPT_RUNS_LOCK:
                    _SCRIPT_RUNS.pop(run_id, None)
                    stopped = run_id in _SCRIPT_STOPPED
                    _SCRIPT_STOPPED.discard(run_id)
            else:
                stopped = False
        if r["timedOut"] and not stopped:
            raise HTTPException(status_code=408, detail="Script execution timed out (5 minutes)")

        output = r["stdout"]
        if r["stderr"]:
            output += f"\n--- STDERR ---\n{r['stderr']}"
        code = r["exitCode"] if r["exitCode"] is not None else -9
        return ScriptExecuteResponse(output=output, exitCode=code, executionTime=time.time() - start_time, stopped=stopped)
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Script execution error: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))
    finally:
        try:
            os.unlink(script_path)
        except OSError:
            pass


@api_router.post("/execute-script/stop")
def stop_script(request: ScriptStopRequest):
    """Stop a script started by /execute-script with this run id, and everything it started."""
    from studio.exec_routes import _kill_tree, refuse_public
    refuse_public()
    with _SCRIPT_RUNS_LOCK:
        p = _SCRIPT_RUNS.get(request.runId)
        if p is None:
            return {"stopped": False}
        _SCRIPT_STOPPED.add(request.runId)
    _kill_tree(p)
    return {"stopped": True}


# ========== AWS S3 VISUALIZER ==========

class S3Config(BaseModel):
    endpoint: Optional[str] = None
    accessKeyId: str
    secretAccessKey: str
    region: str = "us-east-1"
    useLocalStack: bool = False

class S3ListObjectsRequest(BaseModel):
    bucket: str
    prefix: Optional[str] = ""
    endpoint: Optional[str] = None
    accessKeyId: str
    secretAccessKey: str
    region: str = "us-east-1"

class S3DownloadRequest(BaseModel):
    bucket: str
    key: str
    endpoint: Optional[str] = None
    accessKeyId: str
    secretAccessKey: str
    region: str = "us-east-1"

@api_router.post("/s3/list-buckets")
async def list_s3_buckets(config: S3Config):
    """List all S3 buckets"""
    try:
        import boto3
        from botocore.config import Config as BotoConfig
        
        # Configure S3 client
        s3_config = BotoConfig(
            region_name=config.region,
            signature_version='s3v4'
        )
        
        client_kwargs = {
            'aws_access_key_id': config.accessKeyId,
            'aws_secret_access_key': config.secretAccessKey,
            'config': s3_config
        }
        
        if config.endpoint:
            client_kwargs['endpoint_url'] = config.endpoint
        
        s3 = boto3.client('s3', **client_kwargs)
        
        response = s3.list_buckets()
        buckets = [
            {
                'name': bucket['Name'],
                'creationDate': bucket['CreationDate'].isoformat()
            }
            for bucket in response.get('Buckets', [])
        ]
        
        return {"buckets": buckets}
    except Exception as e:
        logger.error(f"S3 list buckets error: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))

@api_router.post("/s3/list-objects")
async def list_s3_objects(request: S3ListObjectsRequest):
    """List objects in an S3 bucket"""
    try:
        import boto3
        from botocore.config import Config as BotoConfig
        
        s3_config = BotoConfig(
            region_name=request.region,
            signature_version='s3v4'
        )
        
        client_kwargs = {
            'aws_access_key_id': request.accessKeyId,
            'aws_secret_access_key': request.secretAccessKey,
            'config': s3_config
        }
        
        if request.endpoint:
            client_kwargs['endpoint_url'] = request.endpoint
        
        s3 = boto3.client('s3', **client_kwargs)
        
        # List objects with delimiter to get folders
        response = s3.list_objects_v2(
            Bucket=request.bucket,
            Prefix=request.prefix or '',
            Delimiter='/'
        )
        
        objects = []
        
        # Add folders
        for prefix in response.get('CommonPrefixes', []):
            folder_name = prefix['Prefix'].replace(request.prefix or '', '').rstrip('/')
            if folder_name:
                objects.append({
                    'key': prefix['Prefix'],
                    'name': folder_name,
                    'isFolder': True
                })
        
        # Add files
        for obj in response.get('Contents', []):
            # Skip the prefix itself
            if obj['Key'] == request.prefix:
                continue
            
            file_name = obj['Key'].replace(request.prefix or '', '')
            if file_name:
                objects.append({
                    'key': obj['Key'],
                    'name': file_name,
                    'size': obj['Size'],
                    'lastModified': obj['LastModified'].isoformat(),
                    'isFolder': False
                })
        
        return {"objects": objects}
    except Exception as e:
        logger.error(f"S3 list objects error: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))

@api_router.post("/s3/download")
async def download_s3_object(request: S3DownloadRequest):
    """Download an object from S3"""
    try:
        import boto3
        from botocore.config import Config as BotoConfig
        
        s3_config = BotoConfig(
            region_name=request.region,
            signature_version='s3v4'
        )
        
        client_kwargs = {
            'aws_access_key_id': request.accessKeyId,
            'aws_secret_access_key': request.secretAccessKey,
            'config': s3_config
        }
        
        if request.endpoint:
            client_kwargs['endpoint_url'] = request.endpoint
        
        s3 = boto3.client('s3', **client_kwargs)
        
        # Get object
        response = s3.get_object(Bucket=request.bucket, Key=request.key)
        
        # Stream the file
        return StreamingResponse(
            io.BytesIO(response['Body'].read()),
            media_type=response.get('ContentType', 'application/octet-stream'),
            headers={
                'Content-Disposition': f'attachment; filename="{request.key.split("/")[-1]}"'
            }
        )
    except Exception as e:
        logger.error(f"S3 download error: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))

@api_router.post("/s3/preview")
async def preview_s3_object(request: S3DownloadRequest):
    """Preview an object from S3 (text files only)"""
    try:
        import boto3
        from botocore.config import Config as BotoConfig
        
        s3_config = BotoConfig(
            region_name=request.region,
            signature_version='s3v4'
        )
        
        client_kwargs = {
            'aws_access_key_id': request.accessKeyId,
            'aws_secret_access_key': request.secretAccessKey,
            'config': s3_config
        }
        
        if request.endpoint:
            client_kwargs['endpoint_url'] = request.endpoint
        
        s3 = boto3.client('s3', **client_kwargs)
        
        # Get object
        response = s3.get_object(Bucket=request.bucket, Key=request.key)
        content = response['Body'].read()
        
        # Try to decode as text
        try:
            text_content = content.decode('utf-8')
            # Limit preview to first 10000 characters
            if len(text_content) > 10000:
                text_content = text_content[:10000] + '\n\n... (truncated)'
            return {"content": text_content}
        except:
            return {"content": "[Binary file - cannot preview]"}
    except Exception as e:
        logger.error(f"S3 preview error: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))

@api_router.post("/s3/delete")
async def delete_s3_object(request: S3DownloadRequest):
    """Delete an object from S3"""
    try:
        import boto3
        from botocore.config import Config as BotoConfig
        
        s3_config = BotoConfig(
            region_name=request.region,
            signature_version='s3v4'
        )
        
        client_kwargs = {
            'aws_access_key_id': request.accessKeyId,
            'aws_secret_access_key': request.secretAccessKey,
            'config': s3_config
        }
        
        if request.endpoint:
            client_kwargs['endpoint_url'] = request.endpoint
        
        s3 = boto3.client('s3', **client_kwargs)
        
        # Delete object
        s3.delete_object(Bucket=request.bucket, Key=request.key)
        
        return {"message": "Object deleted"}
    except Exception as e:
        logger.error(f"S3 delete error: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))

@api_router.post("/s3/presigned-url")
async def get_presigned_url(request: S3DownloadRequest):
    """Generate a presigned URL for an S3 object"""
    try:
        import boto3
        from botocore.config import Config as BotoConfig
        
        s3_config = BotoConfig(
            region_name=request.region,
            signature_version='s3v4'
        )
        
        client_kwargs = {
            'aws_access_key_id': request.accessKeyId,
            'aws_secret_access_key': request.secretAccessKey,
            'config': s3_config
        }
        
        if request.endpoint:
            client_kwargs['endpoint_url'] = request.endpoint
        
        s3 = boto3.client('s3', **client_kwargs)
        
        # Generate presigned URL (valid for 1 hour)
        url = s3.generate_presigned_url(
            'get_object',
            Params={'Bucket': request.bucket, 'Key': request.key},
            ExpiresIn=3600
        )
        
        return {"url": url}
    except Exception as e:
        logger.error(f"S3 presigned URL error: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))

# Credentials for /s3/* travel only in the request body (JSON for the routes
# above, multipart form fields for upload), never in the URL: query strings
# end up in access logs and history.
from fastapi import Form as S3Form, Request as S3Request

S3_QUERY_FORBIDDEN = {'config', 'accesskeyid', 'secretaccesskey', 'aws_access_key_id', 'aws_secret_access_key'}

@api_router.post("/s3/upload")
async def upload_s3_object(
    request: S3Request,
    file: UploadFile = FastAPIFile(...),
    config: str = S3Form(...),
    bucket: str = S3Form(...),
    prefix: str = S3Form("")
):
    """Upload a file to S3. Credentials (config), bucket and prefix are multipart form fields."""
    # Refuse credentials in the URL outright, so no client can keep sending them there.
    if any(name.lower() in S3_QUERY_FORBIDDEN for name in request.query_params.keys()):
        raise HTTPException(
            status_code=400,
            detail="S3 credentials must not be sent in the URL. Send config, bucket and prefix as multipart form fields."
        )
    try:
        config_data = json.loads(config)
        if not isinstance(config_data, dict):
            raise ValueError("config is not an object")
    except ValueError:
        raise HTTPException(status_code=400, detail="config must be a JSON object with accessKeyId, secretAccessKey and region.")
    if not config_data.get('accessKeyId') or not config_data.get('secretAccessKey'):
        raise HTTPException(status_code=400, detail="config needs accessKeyId and secretAccessKey.")
    try:
        import boto3
        from botocore.config import Config as BotoConfig
        
        s3_config = BotoConfig(
            region_name=config_data.get('region') or 'us-east-1',
            signature_version='s3v4'
        )
        
        client_kwargs = {
            'aws_access_key_id': config_data.get('accessKeyId'),
            'aws_secret_access_key': config_data.get('secretAccessKey'),
            'config': s3_config
        }
        
        if config_data.get('endpoint'):
            client_kwargs['endpoint_url'] = config_data['endpoint']
        
        s3 = boto3.client('s3', **client_kwargs)
        
        # Upload file
        key = f"{prefix or ''}{file.filename}"
        s3.upload_fileobj(file.file, bucket, key)
        
        return {"message": "File uploaded", "key": key}
    except Exception as e:
        logger.error(f"S3 upload error: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))

# ========== DOCKER UI ==========

@api_router.get("/docker/status")
def docker_status_route():
    """Whether Docker can be used, and if not why (missing, sdk, daemon, permission). Always 200.
    A plain def: FastAPI runs it in a worker thread, so the ping does not block the event loop."""
    from docker_status import docker_status
    return docker_status()

@api_router.get("/docker/containers")
async def list_docker_containers():
    """List all Docker containers"""
    try:
        import docker
        client = docker.from_env()
        
        containers = []
        for container in client.containers.list(all=True):
            containers.append({
                'id': container.id,
                'name': container.name,
                'image': container.image.tags[0] if container.image.tags else container.image.id[:12],
                'state': container.status,
                'created': container.attrs['Created']
            })
        
        return {"containers": containers}
    except Exception as e:
        logger.error(f"Docker containers list error: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))

@api_router.get("/docker/images")
async def list_docker_images():
    """List all Docker images"""
    try:
        import docker
        client = docker.from_env()
        
        images = []
        for image in client.images.list():
            images.append({
                'id': image.id,
                'tags': image.tags,
                'size': image.attrs.get('Size', 0)
            })
        
        return {"images": images}
    except Exception as e:
        logger.error(f"Docker images list error: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))

@api_router.post("/docker/containers/{container_id}/start")
async def start_docker_container(container_id: str):
    """Start a Docker container"""
    try:
        import docker
        client = docker.from_env()
        container = client.containers.get(container_id)
        container.start()
        return {"message": "Container started"}
    except Exception as e:
        logger.error(f"Docker start error: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))

@api_router.post("/docker/containers/{container_id}/stop")
async def stop_docker_container(container_id: str):
    """Stop a Docker container"""
    try:
        import docker
        client = docker.from_env()
        container = client.containers.get(container_id)
        container.stop()
        return {"message": "Container stopped"}
    except Exception as e:
        logger.error(f"Docker stop error: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))

@api_router.delete("/docker/containers/{container_id}")
async def remove_docker_container(container_id: str):
    """Remove a Docker container"""
    try:
        import docker
        client = docker.from_env()
        container = client.containers.get(container_id)
        container.remove(force=True)
        return {"message": "Container removed"}
    except Exception as e:
        logger.error(f"Docker remove error: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))

@api_router.get("/docker/containers/{container_id}/logs")
async def get_docker_logs(container_id: str):
    """Get container logs"""
    try:
        import docker
        client = docker.from_env()
        container = client.containers.get(container_id)
        logs = container.logs(tail=1000).decode('utf-8')
        return {"logs": logs}
    except Exception as e:
        logger.error(f"Docker logs error: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))

@api_router.delete("/docker/images/{image_id}")
async def remove_docker_image(image_id: str):
    """Remove a Docker image"""
    try:
        import docker
        client = docker.from_env()
        client.images.remove(image_id, force=True)
        return {"message": "Image removed"}
    except Exception as e:
        logger.error(f"Docker image remove error: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))

class DockerBuildRequest(BaseModel):
    dockerfile: str
    imageName: str
    context: Optional[str] = None

@api_router.post("/docker/build")
async def build_docker_image(request: DockerBuildRequest):
    """Build a Docker image"""
    try:
        import docker
        import io
        
        client = docker.from_env()
        
        # Create Dockerfile in memory
        dockerfile_content = request.dockerfile.encode('utf-8')
        fileobj = io.BytesIO(dockerfile_content)
        
        # Build image
        image, build_logs = client.images.build(
            fileobj=fileobj,
            tag=request.imageName,
            rm=True
        )
        
        # Collect build output
        output = []
        for log in build_logs:
            if 'stream' in log:
                output.append(log['stream'])
        
        return {"output": ''.join(output), "imageId": image.id}
    except Exception as e:
        logger.error(f"Docker build error: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))

class DockerPullRequest(BaseModel):
    image: str

@api_router.post("/docker/pull")
async def pull_docker_image(request: DockerPullRequest):
    """Pull a Docker image"""
    try:
        import docker
        client = docker.from_env()
        client.images.pull(request.image)
        return {"message": "Image pulled"}
    except Exception as e:
        logger.error(f"Docker pull error: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))



# Licensing. Devvy is free; every desktop backend verifies its own signed activation and blocks
# only the AI routes and Enterprise routes without one. The licence server half is mounted only on
# the vendor's hosted API.
try:
    from licensing import client as license_client
    api_router.include_router(license_client.router)
    if os.environ.get('APP_MODE') == 'desktop':
        app.middleware("http")(license_client.enforce)
    if os.environ.get('DEVVY_LICENSE_SERVER') == '1':
        from licensing import server as license_server
        api_router.include_router(license_server.router)
except Exception as e:
    logger.error(f"Licensing not loaded: {e}")
    raise

# Devvy Studio v2 tool routes (/api/studio/*)
try:
    from studio import studio_router
    api_router.include_router(studio_router)
except Exception as e:
    logger.warning(f"Studio routes not loaded: {e}")

# Cloud connections (/api/connect/*): Google, Microsoft and Dropbox accounts, files and sync
try:
    from connectors import connect_router
    api_router.include_router(connect_router)
except Exception as e:
    logger.warning(f"Cloud connections not loaded: {e}")

# Usage stats (/api/hit, /api/stats) and the daily GitHub collector, on the public server only; see stats/__init__.py
if public_guard.enabled() or os.environ.get('DEVVY_STATS') == '1': from stats import router as stats_router; api_router.include_router(stats_router)
# The newest desktop release, served by the website as /releases/latest.json (releases_feed.py); public server only.
if public_guard.enabled() or os.environ.get('DEVVY_RELEASES_FEED') == '1': from releases_feed import router as releases_router; api_router.include_router(releases_router)

# Pairing (/api/pair/*): the Devvy web app may use this engine once the user allows it in the
# desktop app or VS Code; local engine only, never public mode or a remote runner. See pairing.py.
import pairing
if pairing.enabled() and not public_guard.enabled():
    api_router.include_router(pairing.router)
    # Outermost, so CORS for the allowlisted web app covers every answer (guard and licence included).
    app.add_middleware(pairing.PairCors)

# The engine about itself (/api/engine/status, stop, restart, free-memory): engine_routes.py. Never
# on the public server.
if not public_guard.enabled():
    import engine_routes
    api_router.include_router(engine_routes.router)
    app.add_middleware(engine_routes.ActivityMiddleware)

# An organisation's tool catalog (/api/catalog/*), on the organisation's hosted Devvy only:
# catalog_server.py, mounted when DEVVY_CATALOG_DIR is set.
import catalog_server
if catalog_server.enabled():
    api_router.include_router(catalog_server.router)

# Include the router AFTER all routes are defined
app.include_router(api_router)

# Devvy's tools for AI assistants (POST /mcp, MCP over Streamable HTTP): local engine only, never in
# public mode or on a remote runner. See mcp_server.py and docs/guide/ai-assistants.md.
import mcp_server
mcp_server.install(app)

# Kayee... Chat Application

A detailed article is published on [Medium](https://levelup.gitconnected.com/create-a-chat-application-in-golang-with-redis-and-reactjs-c75611717f84).

![](kayee.png)

## Setup

### Step 1

Clone the repository

### Step 2

Run `git mod tidy` to install all the Golang dependencies.

### Step 3

Go to `clients` and to install frontend dependencies.

```node
npm install
```

## Run the Application

### Terminal 1

Start HTTP server

```
go run main.go --server=http
```

### Terminal 2

Start WebSocket server

```
go run main.go --server=websocket
```

### Terminal 3

Go to `client` and run

```
npm start
```

Application is live at `localhost:3000`.

![](<https://github.com/schadokar/go-chat-app/blob/main/Videos%20(1).gif>)


For better perms
# Give www-data group ownership of only the required directories
chgrp www-data \
  /sec/root \
  /sec/root/FLTM \
  /sec/root/FLTM/SHFTCCONK \
  /sec/root/FLTM/SHFTCCONK/.well-known

# Owner: rwx; www-data group: execute only; others: no access
chmod 0710 \
  /sec/root \
  /sec/root/FLTM \
  /sec/root/FLTM/SHFTCCONK \
  /sec/root/FLTM/SHFTCCONK/.well-known

# Give www-data read-only access to security.txt
chgrp www-data /sec/root/FLTM/SHFTCCONK/.well-known/security.txt
chmod 0640 /sec/root/FLTM/SHFTCCONK/.well-known/security.txt

# Downloads
chgrp www-data /sec/root/FLTM/SHFTCCONK/.well-known/downloads
chmod 710 /sec/root/FLTM/SHFTCCONK/.well-known/downloads

# Press directory
chgrp www-data /sec/root/FLTM/SHFTCCONK/.well-known/press
chmod 710 /sec/root/FLTM/SHFTCCONK/.well-known/press

# Press assets directory
chgrp www-data /sec/root/FLTM/SHFTCCONK/.well-known/press/assets
chmod 710 /sec/root/FLTM/SHFTCCONK/.well-known/press/assets

When you add files, give Nginx read-only access:
chown root:www-data /path/to/published-file
chmod 640 /path/to/published-file

#TEST it
sudo -u www-data sh -c '
for p in \
  /sec/root/FLTM/SHFTCCONK/.well-known/downloads \
  /sec/root/FLTM/SHFTCCONK/.well-known/press \
  /sec/root/FLTM/SHFTCCONK/.well-known/press/assets
do
    test -x "$p" && echo "TRAVERSE OK: $p" || echo "DENIED: $p"
    test -r "$p" && echo "LISTABLE: $p" || echo "NOT LISTABLE: $p"
done
'
